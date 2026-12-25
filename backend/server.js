const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const dotenv = require('dotenv');
const apiRoutes = require('./routes/api');

dotenv.config();

const REQUIRED_ENV = [
  'JWT_SECRET',
  'ADMIN_KEY',
  'MINIO_ENDPOINT',
  'MINIO_ACCESS_KEY',
  'MINIO_SECRET_KEY',
  'MINIO_BUCKET',
  'MINIO_PUBLIC_URL'
];
for (const key of REQUIRED_ENV) {
  if (!process.env[key]) {
    console.error(`FATAL: ${key} não está definido. Configure-o no .env antes de iniciar o servidor.`);
    process.exit(1);
  }
}
// A chave de admin dá acesso total ao /gestao e é testável pela internet:
// curta demais pode ser adivinhada. Não derruba o servidor, só avisa.
require('./services/mercadopago').warnPublicKey();
if (process.env.ADMIN_KEY.length < 32) {
  console.warn('AVISO: ADMIN_KEY tem menos de 32 caracteres. Gere uma chave forte, ex.: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
}

const app = express();
const PORT = process.env.PORT || 5000;

app.disable('x-powered-by');
app.set('trust proxy', 1); // confiar no X-Forwarded-* do Traefik

// A rede traefik9 é compartilhada com outros projetos: um contêiner vizinho
// pode chamar o backend direto e inventar o X-Forwarded-For, burlando os
// limites por IP (login, cadastro...). Com PROXY_SECRET definido, o Traefik
// injeta o cabeçalho X-Adapter-Proxy (ver docker-compose.yml) e só pedidos
// com ele têm o X-Forwarded-For aceito; os demais contam pelo IP de conexão.
const PROXY_SECRET = process.env.PROXY_SECRET || '';
if (PROXY_SECRET) {
  const crypto = require('crypto');
  const digest = (v) => crypto.createHash('sha256').update(String(v)).digest();
  const expected = digest(PROXY_SECRET);
  app.use((req, res, next) => {
    const got = req.headers['x-adapter-proxy'];
    delete req.headers['x-adapter-proxy'];
    // viaTraefik: veio da internet, e não de outro contêiner (ex.: nginx do site).
    req.viaTraefik = typeof got === 'string' && crypto.timingSafeEqual(digest(got), expected);
    if (!req.viaTraefik) delete req.headers['x-forwarded-for'];
    next();
  });
} else {
  console.warn('AVISO: PROXY_SECRET não definido. Contêineres na rede traefik9 podem falsificar o IP (X-Forwarded-For) e burlar os limites por IP.');
}
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Strict-Transport-Security': 'max-age=31536000'
  });
  next();
});
// Site e API ficam no mesmo endereço: em produção, nenhum outro site precisa
// chamar a API pelo navegador. Em desenvolvimento o painel roda em outra porta.
const siteOrigin = (process.env.APP_URL || '').replace(/\/$/, '');
app.use(cors(process.env.NODE_ENV === 'production' && siteOrigin ? { origin: siteOrigin } : {}));
// O painel salva o perfil inteiro de uma vez: um cardápio de 100 produtos com
// descrição e adicionais passa do limite padrão (100 KB), que vale para o resto.
app.use('/api/users', express.json({ limit: '3mb' }));
app.use(express.json());

// Conecta ao MongoDB. Se o banco ainda não estiver no ar (ex.: a VPS acabou de
// reiniciar), tenta de novo até conseguir. Depois da primeira conexão, o próprio
// driver reconecta sozinho.
const DB_RETRY_MS = 5000;
let stopping = false;
async function connectDb() {
  while (!stopping) {
    try {
      await mongoose.connect(process.env.MONGO_URI || 'mongodb://localhost:27017/digitalcard');
      break;
    } catch (err) {
      console.error(`MongoDB fora do ar, nova tentativa em ${DB_RETRY_MS / 1000}s:`, err.message);
      await mongoose.disconnect().catch(() => {});
      await new Promise(resolve => setTimeout(resolve, DB_RETRY_MS));
    }
  }
  if (stopping) return;
  console.log('MongoDB connected');
  // Resumo mensal por e-mail (verifica de hora em hora; envia no dia 1 após 9h).
  require('./services/monthlyReport').startMonthlyReportScheduler();
  // Aviso de vencimento para quem paga por Pix (de hora em hora, após 9h).
  require('./services/renewalReminder').startRenewalReminderScheduler();
  // Backup parado ou sem cópia externa: avisa o administrador.
  require('./services/backupMonitor').startBackupMonitor();
}
connectDb().catch(err => console.error('Falha ao iniciar os serviços do banco:', err));

// Saúde do serviço (monitor de disponibilidade, ex.: UptimeRobot).
// 200 = API e banco no ar; 503 = banco desconectado.
app.get('/api/health', (req, res) => {
  const dbUp = mongoose.connection.readyState === 1;
  res.status(dbUp ? 200 : 503).json({ ok: dbUp, db: dbUp ? 'up' : 'down', uptime: Math.round(process.uptime()) });
});

// Routes
app.use('/api', apiRoutes);
app.use((req, res) => res.status(404).json({ message: 'Endereço não encontrado.' }));

// Erro antes de chegar à rota (corpo grande demais ou malformado): responde em
// JSON, para o painel mostrar o motivo em vez de uma página de erro.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error(`erro em ${req.method} ${req.path}:`, err);
  const message = status === 413 ? 'Conteúdo grande demais para salvar de uma vez. Reduza textos ou adicionais.'
    : status === 500 ? 'Erro no servidor' : 'Requisição inválida.';
  res.status(status).json({ message });
});

const server = app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

// Desligamento (deploy, reinício): para de aceitar conexões, espera os pedidos
// em andamento terminarem e só então fecha o banco. O limite fica abaixo do
// stop_grace_period do docker-compose, que mata o processo.
const SHUTDOWN_MS = 12 * 1000;
function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`${signal}: encerrando...`);
  setTimeout(() => {
    console.error('Encerrado à força: havia pedidos sem terminar.');
    process.exit(1);
  }, SHUTDOWN_MS).unref();
  server.close(async () => {
    await mongoose.disconnect().catch(() => {});
    process.exit(0);
  });
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
