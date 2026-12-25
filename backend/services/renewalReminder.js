const User = require('../models/User');
const mailer = require('./mailer');
const { PAID_TYPES, todayInBrazil, planPrice, productLimit } = require('../utils/plans');
const { hasLiveSubscription } = require('./subscriptionPayments');

// Quem paga por Pix não renova sozinho: avisa por e-mail 3 dias antes, no dia
// do vencimento e quando o perfil sai do ar. Não avisa quem tem renovação no
// cartão, quem cancelou nem contas que nunca pagaram (cortesia, legado).

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const SEND_FROM_HOUR = 9; // Brasília

const brl = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// 'before' (faltam até 3 dias) | 'today' (vence hoje) | 'expired' (até 2 dias depois) | null
function stageOf(activeUntil, now) {
  const left = new Date(activeUntil).getTime() - now.getTime();
  if (left < 0) return left > -2 * DAY ? 'expired' : null;
  if (left < DAY) return 'today';
  return left < 4 * DAY ? 'before' : null;
}

function buildEmail(user, stage) {
  const [y, m, d] = todayInBrazil(new Date(user.subscription.activeUntil)).split('-');
  const date = `${d}/${m}/${y}`;
  const price = brl(planPrice(user.profileType, productLimit(user)));
  const panel = `${(process.env.APP_URL || '').replace(/\/$/, '')}/admin`;
  const [subject, first] = {
    before: [`Seu plano vence em ${date}`, `O plano de ${user.name} vence em ${date}. Renove para o perfil continuar no ar. Você não perde os dias que faltam.`],
    today: ['Seu plano vence hoje', `O plano de ${user.name} vence hoje. Renove para o perfil não sair do ar.`],
    expired: ['Seu perfil saiu do ar', `O plano de ${user.name} venceu em ${date} e o perfil está fora do ar. Ele volta assim que o pagamento for confirmado, com tudo o que você já montou.`]
  }[stage];
  return {
    subject,
    text: `${first}\n\nPara pagar ${price} com Pix, entre no painel, na aba Plano: ${panel}\n\nSe preferir não se preocupar com isso todo mês, cadastre um cartão na mesma aba e a renovação fica automática.`
  };
}

async function runRenewalReminders(now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', hour: 'numeric', hourCycle: 'h23' }).format(now));
  if (hour < SEND_FROM_HOUR) return { sent: 0 };
  const users = await User.find({
    profileType: { $in: PAID_TYPES },
    'subscription.status': 'active',
    'subscription.payments.0': { $exists: true },
    'subscription.activeUntil': { $gt: new Date(now.getTime() - 2 * DAY), $lt: new Date(now.getTime() + 4 * DAY) }
  }).select('id email name profileType subscription reports').lean();

  let sent = 0;
  for (const u of users) {
    const stage = stageOf(u.subscription.activeUntil, now);
    if (!stage || hasLiveSubscription(u)) continue;
    // Marca antes de enviar: um aviso por etapa de cada vencimento.
    const mark = `${todayInBrazil(new Date(u.subscription.activeUntil))}:${stage}`;
    const claimed = await User.updateOne({ _id: u._id, 'reports.lastRenewalNotice': { $ne: mark } }, { $set: { 'reports.lastRenewalNotice': mark } });
    if (!claimed.modifiedCount) continue;
    try {
      await mailer.sendMail({ to: u.email, ...buildEmail(u, stage) });
      sent += 1;
    } catch (err) {
      console.error(`aviso de vencimento: falha ao enviar para ${u.id}:`, err.message);
    }
  }
  if (sent) console.log(`avisos de vencimento: ${sent} e-mail(s) enviado(s)`);
  return { sent };
}

function startRenewalReminderScheduler() {
  const tick = () => runRenewalReminders().catch(err => console.error('avisos de vencimento:', err.message));
  setTimeout(tick, 90 * 1000).unref();
  setInterval(tick, HOUR).unref();
}

module.exports = { runRenewalReminders, startRenewalReminderScheduler, stageOf, buildEmail };
