const User = require('../models/User');
const Tag = require('../models/Tag');

// Perfil pelo link. Tenta como foi digitado (link de pet é o código da tag, que
// pode ter maiúsculas) e depois em minúsculas ("/Pizzaria" abre "/pizzaria").
// Em cada tentativa, vale o link atual e, se não houver, um link antigo.
async function findProfileBySlug(raw, fields) {
  const typed = String(raw || '').slice(0, 64);
  for (const slug of new Set([typed, typed.toLowerCase()])) {
    const user = await User.findOne({ slug }).select(fields)
      || await User.findOne({ previousSlugs: slug }).select(fields);
    if (user) return user;
  }
  return null;
}

// Perfil pelo endereço permanente /tag/<código>:
//   1) ID da própria conta (contas antigas: = código da tag; contas por
//      assinatura: "u-...", usado para gravar a tag pelo painel);
//   2) tag física vinculada depois a uma conta (envio pelo /gestao).
async function findProfileByTag(raw, fields) {
  const id = String(raw || '').slice(0, 64);
  const user = await User.findOne({ id }).select(fields);
  if (user) return user;
  const tag = await Tag.findOne({ id, activatedBy: { $ne: null } }).select('activatedBy').lean();
  return tag ? User.findOne({ _id: tag.activatedBy }).select(fields) : null;
}

module.exports = { findProfileBySlug, findProfileByTag };
