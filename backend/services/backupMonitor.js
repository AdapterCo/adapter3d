const fs = require('fs/promises');
const path = require('path');
const mailer = require('./mailer');

// Vigia os backups feitos pelo serviço mongo-backup (pasta ./backups da VPS,
// montada aqui só para leitura):
//   - avisa ALERT_EMAIL se o último backup tiver mais de MAX_AGE_HOURS;
//   - envia cada backup novo para fora da VPS, se BACKUP_S3_* estiver definido
//     (qualquer armazenamento compatível com S3). Nunca apaga nada lá: defina
//     a retenção no próprio serviço.

const HOUR = 60 * 60 * 1000;
const MAX_AGE_HOURS = 30; // o backup é diário; a folga cobre atrasos
const FILE_REGEX = /^digitalcard-\d{8}-\d{6}\.archive\.gz$/;

const env = (name) => (process.env[name] || '').trim();
const dir = () => env('BACKUP_DIR') || '/backups';

let s3 = null;
function remote() {
  const bucket = env('BACKUP_S3_BUCKET');
  const endpoint = env('BACKUP_S3_ENDPOINT');
  if (!bucket || !endpoint || !env('BACKUP_S3_ACCESS_KEY') || !env('BACKUP_S3_SECRET_KEY')) return null;
  // O bucket das imagens é público: o banco (clientes, telefones) não pode ir para lá.
  if (bucket === env('MINIO_BUCKET')) throw new Error('BACKUP_S3_BUCKET não pode ser o bucket das imagens, que é público');
  if (!s3) {
    const { S3Client } = require('@aws-sdk/client-s3');
    s3 = new S3Client({
      endpoint,
      region: env('BACKUP_S3_REGION') || 'us-east-1',
      credentials: { accessKeyId: env('BACKUP_S3_ACCESS_KEY'), secretAccessKey: env('BACKUP_S3_SECRET_KEY') },
      forcePathStyle: true
    });
  }
  return { bucket, client: s3 };
}

async function latestBackup() {
  const names = (await fs.readdir(dir())).filter(n => FILE_REGEX.test(n)).sort();
  const name = names.at(-1);
  if (!name) return null;
  const file = path.join(dir(), name);
  const { mtimeMs, size } = await fs.stat(file);
  return { name, file, mtimeMs, size };
}

async function sendOffsite(backup) {
  const target = remote();
  if (!target) return false;
  const { HeadObjectCommand, PutObjectCommand } = require('@aws-sdk/client-s3');
  const where = { Bucket: target.bucket, Key: `adapter3d/${backup.name}` };
  try {
    await target.client.send(new HeadObjectCommand(where));
    return false; // já enviado
  } catch (err) {
    if (err?.$metadata?.httpStatusCode !== 404) throw err;
  }
  await target.client.send(new PutObjectCommand({ ...where, Body: await fs.readFile(backup.file), ContentType: 'application/gzip' }));
  console.log(`backup: ${backup.name} copiado para fora da VPS`);
  return true;
}

const lastAlert = new Map(); // problema -> quando avisou (no máximo 1 e-mail por dia)
async function alert(kind, message, now) {
  console.error(`backup: ${message}`);
  const to = env('ALERT_EMAIL');
  if (!to || now - (lastAlert.get(kind) || 0) < 24 * HOUR) return;
  lastAlert.set(kind, now);
  try {
    await mailer.sendMail({
      to,
      subject: 'Adapter Cards: problema no backup',
      text: `${message}\n\nNa VPS, veja o que aconteceu com:\ndocker compose logs --tail=50 mongo-backup backend`
    });
  } catch (err) {
    lastAlert.delete(kind); // tenta de novo na próxima verificação
    console.error('backup: falha ao enviar o aviso:', err.message);
  }
}

async function checkBackups(now = Date.now()) {
  let backup;
  try {
    backup = await latestBackup();
  } catch (err) {
    return alert('read', `não foi possível ler a pasta de backups (${err.code || err.message}).`, now);
  }
  if (!backup || now - backup.mtimeMs > MAX_AGE_HOURS * HOUR) {
    await alert('old', backup ? `o último backup do banco é de ${new Date(backup.mtimeMs).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}.` : 'nenhum backup do banco encontrado.', now);
  }
  if (!backup) return;
  try {
    await sendOffsite(backup);
  } catch (err) {
    await alert('offsite', `a cópia do backup para fora da VPS falhou (${err.name}: ${err.message}).`, now);
  }
}

function startBackupMonitor() {
  // Só faz sentido no contêiner (em desenvolvimento a pasta não existe).
  if (process.env.NODE_ENV !== 'production') return;
  const tick = () => checkBackups().catch(err => console.error('backup:', err.message));
  setTimeout(tick, 5 * 60 * 1000).unref();
  setInterval(tick, HOUR).unref();
}

module.exports = { checkBackups, startBackupMonitor };
