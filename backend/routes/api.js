const express = require('express');
const router = express.Router();
const multer = require('multer');

const authController = require('../controllers/authController');
const accountController = require('../controllers/accountController');
const userController = require('../controllers/userController');
const adminController = require('../controllers/adminController');
const googleReviewController = require('../controllers/googleReviewController');
const statsController = require('../controllers/statsController');
const ogController = require('../controllers/ogController');
const billingController = require('../controllers/billingController');
const checkoutController = require('../controllers/checkoutController');
const customerController = require('../controllers/customerController');
const auth = require('../middleware/authMiddleware');
const adminAuth = require('../middleware/adminAuth');
const rateLimit = require('../middleware/rateLimit');

// Uploads vão direto pro MinIO. Multer só parseia o multipart em memória.
// Sem limites de campos/partes, o multer aceitaria campos de texto sem fim
// (1 MB cada) guardados na memória do processo compartilhado por todas as lojas.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 10, fieldSize: 10 * 1024, parts: 12 }
});

// Erros do multer viram resposta clara (em vez do erro genérico do Express).
const uploadImage = (req, res, next) => upload.single('image')(req, res, (err) => {
  if (!err) return next();
  if (err instanceof multer.MulterError) {
    return err.code === 'LIMIT_FILE_SIZE'
      ? res.status(413).json({ message: 'Imagem muito grande (máximo 5 MB).' })
      : res.status(400).json({ message: 'Envio inválido. Envie uma única imagem.' });
  }
  next(err);
});

// Limites por IP contra força bruta de senha e enumeração de IDs de tag.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 10,
  message: 'Muitas tentativas de login. Aguarde alguns minutos e tente novamente.'
});
const tagLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 20,
  message: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.'
});
const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 10,
  message: 'Muitos cadastros a partir desta rede. Tente novamente mais tarde.'
});

// Auth Routes
router.post('/auth/login', loginLimiter, authController.login);
router.post('/auth/validate-tag', tagLimiter, authController.validateTag);
router.post('/auth/register', registerLimiter, authController.register);
router.get('/auth/me', auth, authController.getMe);

// Recuperação de senha (limites baixos: cada pedido dispara um e-mail).
router.post('/auth/forgot-password', rateLimit({
  windowMs: 60 * 60 * 1000, max: 5,
  message: 'Muitos pedidos de recuperação. Tente novamente mais tarde.'
}), authController.forgotPassword);
router.post('/auth/reset-password', rateLimit({
  windowMs: 15 * 60 * 1000, max: 10,
  message: 'Muitas tentativas. Aguarde alguns minutos.'
}), authController.resetPassword);

// Trocar senha e e-mail pelo painel (pedem a senha atual).
router.post('/auth/change-password', auth, rateLimit({
  windowMs: 15 * 60 * 1000, max: 10,
  message: 'Muitas tentativas. Aguarde alguns minutos.'
}), accountController.changePassword);
router.post('/auth/change-email', auth, rateLimit({
  windowMs: 60 * 60 * 1000, max: 5,
  message: 'Muitos pedidos de troca de e-mail. Tente novamente mais tarde.'
}), accountController.changeEmail);
router.post('/auth/confirm-email', rateLimit({
  windowMs: 15 * 60 * 1000, max: 10,
  message: 'Muitas tentativas. Aguarde alguns minutos.'
}), accountController.confirmEmail);

// Prévia de link (Open Graph) para WhatsApp/Instagram/Facebook. O nginx do
// frontend encaminha para cá só os robôs de prévia; pessoas recebem o SPA.
// Limite só para quem chama direto da internet: os robôs chegam pelo nginx, todos
// com o mesmo IP, e são limitados lá (limit_req em frontend/nginx.conf).
const ogLimiter = rateLimit({
  windowMs: 60 * 1000, max: 30, failuresOnly: true,
  message: 'Muitas requisições. Tente novamente em instantes.'
});
const ogLimit = (req, res, next) => (req.viaTraefik ? ogLimiter(req, res, next) : next());
router.get('/og/tag/:id', ogLimit, ogController.byTag);
router.get('/og/:slug', ogLimit, ogController.bySlug);

// Public Card Route (By Slug)
router.get('/users/slug/:slug', userController.getUserBySlug);

// Tag Redirect Route (Find slug by Tag ID)
// Roda a cada leitura de NFC/QR: só código inexistente conta, para impedir
// varrer milhares de IDs sem travar uma loja cheia no mesmo Wi-Fi.
router.get('/users/tag/:id', rateLimit({
  windowMs: 60 * 1000, max: 60, failuresOnly: true,
  message: 'Muitas requisições. Tente novamente em instantes.'
}), userController.getUserByTagId);

// Cupom digitado no carrinho (os códigos não vão no perfil público).
// Só código errado conta: impede testar códigos em massa.
router.post('/coupons/check', rateLimit({
  windowMs: 15 * 60 * 1000, max: 40, failuresOnly: true,
  message: 'Muitas tentativas de cupom. Aguarde alguns minutos.'
}), userController.checkCoupon);

// Protected User Update Route
router.put('/users/:id', auth, userController.updateUser);

// Upload Route (auth-protected — só usuários logados podem subir arquivos)
router.post('/upload', auth, uploadImage, userController.uploadImage);

// Avaliação Google: resolve link do Maps → link direto de avaliação (serviço externo).
// Limitado para não sobrecarregar o serviço de terceiros.
router.post('/google-review', auth, rateLimit({
  windowMs: 15 * 60 * 1000, max: 15,
  message: 'Muitas tentativas de gerar o link. Aguarde alguns minutos.'
}), googleReviewController.resolve);
router.delete('/google-review', auth, googleReviewController.remove);

// Estatísticas. /track é público (perfis enviam via sendBeacon como text/plain,
// que não exige preflight de CORS); /stats exige login do lojista.
router.post('/track', rateLimit({
  windowMs: 60 * 1000, max: 600, // clientes no mesmo Wi-Fi contam juntos
  message: 'Muitas requisições.'
}), express.text({ type: 'text/plain', limit: '16kb' }), statsController.track);
router.get('/stats', auth, statsController.getStats);

// Lista de clientes (com consentimento). POST é público (carrinho); GET/DELETE do lojista.
router.post('/customers', rateLimit({
  windowMs: 60 * 60 * 1000, max: 200, // clientes no mesmo Wi-Fi contam juntos
  message: 'Muitas requisições.'
}), customerController.register);
router.get('/customers', auth, customerController.list);
router.delete('/customers/:id', auth, customerController.remove);
router.post('/customers/:id/redeem', auth, customerController.redeem);
router.post('/customers/:id/confirm', auth, customerController.confirm);
router.post('/customers/:id/discard', auth, customerController.discard);

// Assinaturas (cardápio/vitrine) via Mercado Pago.
router.get('/billing/prices', billingController.prices);
// Pagamento dentro do site: a conta só é criada depois de aprovado.
const checkoutLimit = rateLimit({
  windowMs: 60 * 60 * 1000, max: 30,
  message: 'Muitas tentativas de pagamento. Tente novamente mais tarde.'
});
const statusLimit = rateLimit({ // a tela consulta a cada 5 s
  windowMs: 60 * 1000, max: 60,
  message: 'Muitas consultas. Aguarde um instante.'
});
router.post('/billing/checkout/check', checkoutLimit, checkoutController.signupCheck);
router.post('/billing/checkout/pix', checkoutLimit, checkoutController.signupPix);
router.post('/billing/checkout/card', checkoutLimit, checkoutController.signupCard);
router.post('/billing/checkout/:id/status', statusLimit, checkoutController.signupStatus);
router.post('/billing/pix', auth, checkoutLimit, checkoutController.renewPix);
router.get('/billing/pix/:paymentId', auth, statusLimit, checkoutController.renewStatus);
router.post('/billing/card', auth, checkoutLimit, checkoutController.renewCard);
router.get('/billing/me', auth, billingController.me);
router.post('/billing/cancel', auth, billingController.cancel);
router.post('/billing/plan', auth, billingController.changePlan);
router.post('/billing/webhook', billingController.webhook);

// Admin Routes (protegidas por X-Admin-Key header — sem JWT)
router.post('/admin/tags', adminAuth, adminController.createTags);
router.get('/admin/tags', adminAuth, adminController.listTags);
router.delete('/admin/tags/:id', adminAuth, adminController.deleteTag);
router.get('/admin/summary', adminAuth, adminController.summary);
router.get('/admin/users', adminAuth, adminController.listUsers);
router.post('/admin/users/:id/active-until', adminAuth, adminController.setActiveUntil);
router.post('/admin/users/:id/block', adminAuth, adminController.setBlocked);
router.delete('/admin/users/:id', adminAuth, adminController.deleteUser);
router.get('/admin/shipments', adminAuth, adminController.listShipments);
router.post('/admin/shipments/:id/link-tag', adminAuth, adminController.linkTag);
router.post('/admin/users/:id/send-report', adminAuth, adminController.sendReport);

module.exports = router;
