// Dados de acesso do lojista logado: trocar senha e e-mail pelo painel.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const mailer = require('../services/mailer');
const { MIN_PASSWORD_LENGTH, EMAIL_COLLATION, normalizeEmail, isValidEmail } = require('../utils/validation');

const EMAIL_TOKEN_TTL_MS = 60 * 60 * 1000; // 1 hora
const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');
const appUrl = () => (process.env.APP_URL || '').replace(/\/$/, '');

// Quem pega o painel aberto não pode trocar o acesso sem saber a senha.
async function ownerWithPassword(req, password) {
  const user = await User.findOne({ id: req.user.id }).select('id slug email name password tokenVersion');
  const ok = user && typeof password === 'string' && await bcrypt.compare(password, user.password);
  return ok ? user : null;
}

// POST /api/auth/change-password { currentPassword, password }
// Derruba os outros aparelhos e devolve um login novo para este.
exports.changePassword = async (req, res) => {
  try {
    const { currentPassword, password } = req.body || {};
    if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({ message: `A nova senha precisa ter pelo menos ${MIN_PASSWORD_LENGTH} caracteres.` });
    }
    const user = await ownerWithPassword(req, currentPassword);
    if (!user) return res.status(400).json({ message: 'Senha atual incorreta.' });

    const version = (user.tokenVersion || 0) + 1;
    await User.updateOne({ _id: user._id }, {
      $set: {
        password: await bcrypt.hash(password, await bcrypt.genSalt(10)),
        tokenVersion: version,
        resetPasswordHash: null,
        resetPasswordExpires: null
      }
    });
    mailer.sendInBackground({
      to: user.email,
      subject: 'Sua senha foi alterada - Adapter Cards',
      text: `Olá! A senha do painel de ${user.name} foi alterada agora.\n\nSe não foi você, crie uma nova senha imediatamente: ${appUrl()}/esqueci-senha`
    }, `aviso de senha de ${user.id}`);

    const token = jwt.sign({ user: { id: user.id, slug: user.slug, v: version } }, process.env.JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, message: 'Senha alterada! Os outros aparelhos foram desconectados.' });
  } catch (error) {
    console.error('changePassword error:', error);
    res.status(500).json({ message: 'Erro no servidor' });
  }
};

// POST /api/auth/change-email { password, email }
// O e-mail só muda quando o link enviado ao endereço NOVO é aberto: um erro de
// digitação não pode deixar o lojista sem acesso e sem recuperação de senha.
exports.changeEmail = async (req, res) => {
  try {
    const email = normalizeEmail(req.body?.email);
    if (!isValidEmail(email)) return res.status(400).json({ message: 'Informe um e-mail válido.' });
    const user = await ownerWithPassword(req, req.body?.password);
    if (!user) return res.status(400).json({ message: 'Senha incorreta.' });
    if (email === normalizeEmail(user.email)) return res.status(400).json({ message: 'Este já é o e-mail da conta.' });
    if (await User.findOne({ email }).collation(EMAIL_COLLATION).select('_id')) {
      return res.status(400).json({ message: 'Este e-mail já está em uso.' });
    }

    const token = crypto.randomBytes(32).toString('hex');
    await User.updateOne({ _id: user._id }, {
      $set: { pendingEmail: email, emailChangeHash: hashToken(token), emailChangeExpires: new Date(Date.now() + EMAIL_TOKEN_TTL_MS) }
    });
    try {
      await mailer.sendMail({
        to: email,
        subject: 'Confirme seu novo e-mail - Adapter Cards',
        text: `Olá! Recebemos um pedido para usar este e-mail no painel de ${user.name}.\n\nPara confirmar, acesse: ${appUrl()}/confirmar-email?token=${token}\n\nO link vale por 1 hora. Se não foi você, ignore este e-mail.`
      });
    } catch (err) {
      console.error(`troca de e-mail de ${user.id}: falha ao enviar:`, err.message);
      return res.status(503).json({ message: 'Não foi possível enviar o e-mail de confirmação. Confira o endereço e tente de novo.' });
    }
    res.json({ pendingEmail: email, message: `Enviamos um link para ${email}. O e-mail só muda depois que você abrir esse link.` });
  } catch (error) {
    console.error('changeEmail error:', error);
    res.status(500).json({ message: 'Erro no servidor' });
  }
};

// POST /api/auth/confirm-email { token } — link aberto no e-mail novo.
exports.confirmEmail = async (req, res) => {
  const expired = () => res.status(400).json({ message: 'Link inválido ou expirado. Peça a troca de novo no painel.' });
  try {
    const token = typeof req.body?.token === 'string' ? req.body.token : '';
    if (!/^[a-f0-9]{64}$/.test(token)) return expired();
    const hash = hashToken(token);
    const user = await User.findOne({ emailChangeHash: hash, emailChangeExpires: { $gt: new Date() } }).select('id name email pendingEmail');
    if (!user?.pendingEmail) return expired();
    const taken = () => res.status(400).json({ message: 'Este e-mail já está em uso em outra conta.' });
    const other = await User.findOne({ email: user.pendingEmail }).collation(EMAIL_COLLATION).select('id');
    if (other && other.id !== user.id) return taken();

    try {
      // Links de senha enviados ao endereço antigo deixam de valer.
      await User.updateOne({ _id: user._id, emailChangeHash: hash }, {
        $set: { email: user.pendingEmail, pendingEmail: '', emailChangeHash: null, emailChangeExpires: null, resetPasswordHash: null, resetPasswordExpires: null }
      });
    } catch (err) {
      if (err?.code === 11000) return taken();
      throw err;
    }
    mailer.sendInBackground({
      to: user.email,
      subject: 'O e-mail da sua conta foi alterado - Adapter Cards',
      text: `Olá! O e-mail de acesso de ${user.name} foi trocado e este endereço não entra mais no painel.\n\nSe não foi você, escreva para contato@adapterco.com.br.`
    }, `aviso de e-mail de ${user.id}`);
    res.json({ email: user.pendingEmail, message: 'E-mail confirmado! Use o novo endereço para entrar no painel.' });
  } catch (error) {
    console.error('confirmEmail error:', error);
    res.status(500).json({ message: 'Erro no servidor' });
  }
};
