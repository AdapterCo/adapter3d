const nodemailer = require('nodemailer');

// Envio de e-mails transacionais (recuperação de senha).
//
// Variáveis (mesmo padrão das outras aplicações):
//   SMTP_HOST, SMTP_PORT, SMTP_SECURE (true/false), SMTP_USER, SMTP_PASSWORD, EMAIL_FROM
// Também aceita os nomes antigos SMTP_PASS e SMTP_FROM.
// Sem SMTP_HOST ou remetente, o e-mail é apenas registrado no log do servidor.

const host = process.env.SMTP_HOST;
const port = Number(process.env.SMTP_PORT) || 587;
const user = process.env.SMTP_USER;
const pass = process.env.SMTP_PASSWORD || process.env.SMTP_PASS;
const from = process.env.EMAIL_FROM || process.env.SMTP_FROM;
// SMTP_SECURE explícito tem prioridade; sem ele, TLS direto só na porta 465
// (na 587 a conexão é atualizada com STARTTLS automaticamente).
const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE.trim().toLowerCase() === 'true' : port === 465;

const missing = [!host && 'SMTP_HOST', !from && 'EMAIL_FROM'].filter(Boolean);
const configured = missing.length === 0;

const transport = configured
  ? nodemailer.createTransport({
      host,
      port,
      secure,
      auth: user ? { user, pass } : undefined
    })
  : null;

if (configured) {
  console.log(`SMTP configurado: ${host}:${port} (secure=${secure}), remetente ${from}`);
} else {
  console.warn(`SMTP não configurado (faltando: ${missing.join(', ')}): e-mails serão apenas registrados no log.`);
}

async function sendMail({ to, subject, text, html }) {
  if (!transport) {
    // Em produção sem o texto: ele pode ter o link de redefinição de senha.
    const body = process.env.NODE_ENV === 'production' ? '' : `\n${text}`;
    console.log(`[e-mail não enviado - SMTP ausente] Para: ${to} | Assunto: ${subject}${body}`);
    return;
  }
  await transport.sendMail({ from, to, subject, text, html });
}

// Recusa definitiva do servidor de e-mail (5xx, ex.: endereço inexistente):
// não adianta insistir. Queda de rede e erros 4xx são passageiros.
const isPermanent = (err) => err?.responseCode >= 500;

const RETRY_MS = [60 * 1000, 10 * 60 * 1000];

// Envia sem fazer ninguém esperar e tenta de novo em falha passageira.
function sendInBackground(mail, label, attempt = 0) {
  return module.exports.sendMail(mail).catch(err => {
    const delay = isPermanent(err) ? undefined : RETRY_MS[attempt];
    console.error(`${label}: falha ao enviar e-mail${delay ? `, nova tentativa em ${delay / 60000} min` : ''}:`, err.message);
    if (delay) setTimeout(() => sendInBackground(mail, label, attempt + 1), delay).unref();
  });
}

module.exports = { sendMail, sendInBackground, isPermanent, isConfigured: () => configured };
