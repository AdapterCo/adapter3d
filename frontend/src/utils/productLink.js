import { copyText } from '../services/feedback';

// Link direto de produto: /<slug>?p=<id>. Abre o perfil com o produto já aberto
// e, colado no WhatsApp/Instagram, mostra a prévia do produto (rota /api/og).

export const productUrl = (slug, productId) => `${window.location.origin}/${slug}?p=${encodeURIComponent(productId)}`;

// Endereço permanente (o da tag) usado nos QRs impressos e nas tags NFC: continua valendo se o
// lojista trocar o link. qr=1 avisa na mensagem que a pessoa viu na loja.
export const productQrUrl = (tagId, productId) => `${window.location.origin}/tag/${encodeURIComponent(tagId)}?p=${encodeURIComponent(productId)}&qr=1`;

export function cameFromQr() {
  try { return new URLSearchParams(window.location.search).get('qr') === '1'; } catch { return false; }
}

export function readProductParam() {
  try { return new URLSearchParams(window.location.search).get('p') || null; } catch { return null; }
}

// Mantém ?p= na barra de endereço enquanto o produto está aberto (preserva
// outros parâmetros, como ?mesa=). Não cria entradas no histórico.
export function setProductParam(productId) {
  try {
    const url = new URL(window.location.href);
    if (productId) url.searchParams.set('p', productId);
    else url.searchParams.delete('p');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  } catch { /* ambiente sem history */ }
}

// Compartilhar: menu nativo do celular ou copiar o link.
export async function shareProduct({ slug, product, storeName }) {
  const url = productUrl(slug, product._id);
  const title = storeName ? `${product.name} · ${storeName}` : product.name;
  if (navigator.share) {
    try { await navigator.share({ title, url }); return; } catch (e) { if (e?.name === 'AbortError') return; }
  }
  await copyText(url);
}
