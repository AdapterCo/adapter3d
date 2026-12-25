// Rate limiter em memória por IP (janela fixa). Suficiente para uma única
// instância do backend; se escalar para várias réplicas, trocar por Redis.
// O visitante é identificado por utils/clientKey (Traefik + Cloudflare).
const clientKey = require('../utils/clientKey');

// failuresOnly: só respostas de erro contam. Para rotas que muita gente usa na
// mesma rede (Wi-Fi da loja): quem acerta não gasta a cota de ninguém, e quem
// tenta adivinhar códigos continua limitado. A tentativa conta na chegada e é
// devolvida se der certo, para pedidos simultâneos não escaparem.
module.exports = function rateLimit({ windowMs, max, message, failuresOnly = false }) {
  const hits = new Map(); // ip -> { count, resetAt }

  // Limpeza periódica para o Map não crescer indefinidamente.
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [ip, entry] of hits) {
      if (entry.resetAt <= now) hits.delete(ip);
    }
  }, windowMs);
  sweep.unref();

  return function (req, res, next) {
    const now = Date.now();
    const ip = clientKey(req);
    let entry = hits.get(ip);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(ip, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.resetAt - now) / 1000)));
      return res.status(429).json({ message });
    }
    if (failuresOnly) {
      const counted = entry;
      res.on('finish', () => { if (res.statusCode < 400) counted.count -= 1; });
    }
    next();
  };
};
