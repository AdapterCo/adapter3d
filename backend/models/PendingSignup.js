const mongoose = require('mongoose');

// Cadastro aguardando o primeiro pagamento. Ainda NÃO é uma conta: não tem
// login, painel nem link. A conta (User) só nasce quando o Mercado Pago aprova
// o pagamento; se ele não vier, o Mongo apaga este registro sozinho (expiresAt).
const pendingSignupSchema = new mongoose.Schema({
  _id: { type: String },                       // vai na external_reference do pagamento
  key: { type: String, required: true },       // segredo só do navegador que se cadastrou
  state: { type: String, enum: ['waiting', 'processing', 'done'], default: 'waiting' },
  claimedAt: { type: Date, default: null },
  method: { type: String, enum: ['pix', 'card'], required: true },
  amount: { type: Number, required: true },
  paymentId: { type: String, default: '' },
  // Dados do cadastro já validados (senha só como hash). Apagados ao concluir.
  data: { type: mongoose.Schema.Types.Mixed, default: null },
  // Token de uso único do Mercado Pago para a renovação (não é o cartão).
  recurringToken: { type: String, default: '' },
  userId: { type: String, default: '' },
  // Pagou, mas o e-mail ganhou conta no meio do caminho: o mês foi creditado
  // nela e este navegador não recebe login.
  merged: { type: Boolean, default: false },
  expiresAt: { type: Date, required: true, expires: 0 }
}, { versionKey: false, timestamps: true });

module.exports = mongoose.model('PendingSignup', pendingSignupSchema);
