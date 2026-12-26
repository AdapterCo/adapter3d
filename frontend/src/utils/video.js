// Link de vídeo colado pelo lojista -> endereço para tocar dentro da página.
// Mesma lista aceita pelo servidor (backend/utils/productPage.js).
export function parseVideo(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  let url;
  try { url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`); } catch { return null; }
  const host = url.hostname.replace(/^(www|m)\./, '');
  const parts = url.pathname.split('/').filter(Boolean);

  if (host === 'youtube.com' || host === 'youtu.be') {
    const inPath = ['shorts', 'live', 'embed'].includes(parts[0]);
    const id = host === 'youtu.be' ? parts[0] : inPath ? parts[1] : parts[0] === 'watch' ? url.searchParams.get('v') : null;
    if (!/^[\w-]{11}$/.test(id || '')) return null;
    return {
      provider: 'YouTube',
      vertical: parts[0] === 'shorts',
      thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      embed: `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1`
    };
  }
  if (host === 'instagram.com') {
    const at = parts.findIndex(p => ['p', 'reel', 'reels', 'tv'].includes(p));
    const id = at >= 0 && at <= 1 ? parts[at + 1] : null;
    if (!/^[\w-]{5,20}$/.test(id || '')) return null;
    return {
      provider: 'Instagram',
      vertical: true,
      thumb: null,
      embed: `https://www.instagram.com/${parts[at] === 'p' ? 'p' : parts[at] === 'tv' ? 'tv' : 'reel'}/${id}/embed/`
    };
  }
  return null;
}
