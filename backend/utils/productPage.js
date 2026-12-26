// Página do produto: fotos extras, vídeo e ficha técnica.

const MAX_GALLERY = 8; // além da foto principal
const MAX_SPECS = 20;

// Aceita só YouTube e Instagram: são os que o site sabe tocar dentro da página
// (mesma regra em frontend/src/utils/video.js).
const VIDEO_REGEX = /^https:\/\/((www\.|m\.)?youtube\.com\/(watch\?\S*\bv=|shorts\/|live\/|embed\/)[\w-]{11}|youtu\.be\/[\w-]{11}|(www\.)?instagram\.com\/([\w.]+\/)?(p|reel|reels|tv)\/[\w-]{5,20})([/?&#]\S*)?$/;

const isVideoUrl = (v) => !v || VIDEO_REGEX.test(v);

const text = (v) => (typeof v === 'string' ? v.trim() : '');

// Campos vindos do painel: tira linhas vazias e fotos repetidas. O que passar do
// limite é recusado pelo modelo, com mensagem, em vez de sumir calado.
function sanitizeProductPage(p) {
  const gallery = (Array.isArray(p?.gallery) ? p.gallery : []).map(text)
    .filter((url, i, all) => /^https?:\/\//.test(url) && url !== p.image && all.indexOf(url) === i);
  const specs = (Array.isArray(p?.specs) ? p.specs : [])
    .map((s) => ({ name: text(s?.name), value: text(s?.value) }))
    .filter((s) => s.name || s.value);
  const raw = text(p?.video);
  const video = raw && !/^https?:\/\//i.test(raw) ? `https://${raw}` : raw.replace(/^http:/i, 'https:');
  return { gallery, specs, video };
}

module.exports = { MAX_GALLERY, MAX_SPECS, isVideoUrl, sanitizeProductPage };
