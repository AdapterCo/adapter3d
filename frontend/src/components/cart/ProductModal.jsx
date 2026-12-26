import { useEffect, useRef, useState } from 'react';
import { X, ImageIcon, ShoppingBag, MessageCircle, Share2, ArrowLeft } from 'lucide-react';
import { cameFromQr, productUrl, shareProduct } from '../../utils/productLink';
import { parseVideo } from '../../utils/video';
import { ProductGallery, ProductVideo } from './ProductGallery';
import { centsToBRL, buildWhatsappLink } from '../admin/utils';
import { QtyControl } from './CartUI';
import { groupsOf, groupRule, hasPromo, optionsLabel, unitPrice, validateSelection } from '../../utils/productOptions';

// Preço com "de/por" quando há preço promocional.
export function PriceTag({ product, color, className = '' }) {
  return (
    <span className={`inline-flex items-baseline gap-2 flex-wrap ${className}`}>
      {hasPromo(product) && <s className="text-sm font-normal text-gray-400">{centsToBRL(product.compareAtPrice)}</s>}
      <span style={{ color }}>{centsToBRL(product.price)}</span>
    </span>
  );
}

export const SoldOutBadge = ({ className = '' }) => (
  <span className={`inline-block px-2 py-0.5 rounded-full bg-gray-800 text-white text-xs font-semibold ${className}`}>Esgotado</span>
);

// Detalhe do produto: foto, descrição, variações/adicionais e quantidade.
// Com mais fotos, vídeo ou detalhes, vira uma página inteira.
// Sem carrinho ativo, oferece o WhatsApp com as opções escolhidas.
export default function ProductModal({ product, data, cart, buttonStyle, accentColor, onClose }) {
  const [qty, setQty] = useState(1);
  const [chosen, setChosen] = useState([]);
  const [error, setError] = useState('');
  const groups = groupsOf(product);
  const photos = [...new Set([product.image, ...(product.gallery || [])].filter(Boolean))];
  const video = parseVideo(product.video);
  const specs = (product.specs || []).filter(s => s.value?.trim());
  const isMenu = data.profileType === 'menu';
  const isPage = photos.length > 1 || !!video || specs.length > 0;

  // Na página inteira, o "voltar" do celular volta para a loja em vez de sair.
  const usesHistory = isPage && !data._preview;
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });
  useEffect(() => {
    if (!usesHistory) return;
    if (!window.history.state?.productPage) window.history.pushState({ ...window.history.state, productPage: true }, '');
    const onPop = () => onCloseRef.current();
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [usesHistory]);
  const close = () => (usesHistory ? window.history.back() : onClose());

  const share = () => {
    shareProduct({ slug: data.slug, product, storeName: data.name });
  };
  const price = unitPrice(product, chosen);

  const toggle = (g, optionId) => {
    setError('');
    const id = String(optionId);
    const inGroup = new Set(g.options.map(o => String(o._id)));
    const max = Math.max(1, Number(g.max) || 1);
    setChosen(prev => {
      if (prev.includes(id)) return prev.filter(x => x !== id);
      if (max === 1) return [...prev.filter(x => !inGroup.has(x)), id]; // escolha única troca
      if (prev.filter(x => inGroup.has(x)).length >= max) return prev; // limite do grupo
      return [...prev, id];
    });
  };

  const addToCart = () => {
    const err = validateSelection(product, chosen);
    if (err) return setError(err);
    cart.add(product._id, qty, chosen);
    close();
  };

  const whatsappLink = () => {
    const opts = optionsLabel(product, chosen);
    const place = isMenu ? 'no cardápio' : 'na loja';
    const intro = cameFromQr() ? `Olá! Vi ${place}` : isMenu ? 'Olá! Quero saber mais sobre' : 'Olá! Tenho interesse em';
    const link = data.slug && !data._preview ? `\n${productUrl(data.slug, product._id)}` : '';
    return buildWhatsappLink(data.whatsapp, `${intro}: ${product.name}${opts ? ` (${opts})` : ''} - ${centsToBRL(price)}${link}`);
  };

  const canShare = data.slug && !data._preview;

  const heading = (
    <div>
      <h2 className={`font-bold text-gray-900 ${isPage ? 'text-2xl' : 'text-xl pr-8'}`}>{product.name || '(sem nome)'}</h2>
      {product.description && <p className="text-sm text-gray-600 mt-1 whitespace-pre-line">{product.description}</p>}
      <div className="mt-2 text-2xl font-bold flex items-center gap-2">
        <PriceTag product={product} color={accentColor} />
        {product.soldOut && <SoldOutBadge />}
      </div>
    </div>
  );

  const options = (
    <>
      {!product.soldOut && groups.map(g => {
        const single = Math.max(1, Number(g.max) || 1) === 1;
        return (
          <fieldset key={g._id} className="border rounded-xl">
            <legend className="sr-only">{g.name}</legend>
            <div className="flex items-center justify-between px-3 py-2 bg-gray-50 rounded-t-xl">
              <span className="font-semibold text-sm text-gray-900">{g.name}</span>
              <span className={`text-xs ${Number(g.min) > 0 ? 'text-gray-800 font-semibold' : 'text-gray-500'}`}>{groupRule(g)}</span>
            </div>
            {g.options.map(o => {
              const id = String(o._id);
              const checked = chosen.includes(id);
              return (
                <label key={id} className="flex items-center gap-3 px-3 py-2.5 border-t text-sm cursor-pointer">
                  <input
                    type={single ? 'radio' : 'checkbox'} name={`g-${g._id}`} checked={checked}
                    onChange={() => toggle(g, id)}
                    // Rádio marcado de grupo opcional: clicar de novo desmarca.
                    onClick={() => { if (single && checked && !(Number(g.min) > 0)) toggle(g, id); }}
                    className="w-4 h-4"
                  />
                  <span className="flex-grow text-gray-800">{o.name}</span>
                  {o.price > 0 && <span className="text-gray-600">+ {centsToBRL(o.price)}</span>}
                </label>
              );
            })}
          </fieldset>
        );
      })}
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
    </>
  );

  const interestButton = (primary) => (
    <a href={whatsappLink()} target="_blank" rel="noopener noreferrer"
      className={`w-full flex items-center justify-center p-3 rounded-xl font-semibold ${primary ? 'shadow-sm' : 'border border-gray-300 text-gray-800 hover:bg-gray-50'}`} style={primary ? buttonStyle : undefined}>
      <MessageCircle className="w-5 h-5 mr-2" /> {!isPage ? 'Comprar via WhatsApp' : isMenu ? 'Perguntar no WhatsApp' : 'Tenho interesse'}
    </a>
  );

  const actions = product.soldOut ? (
    <p className="text-center text-sm text-gray-500 py-2">Produto esgotado no momento.</p>
  ) : cart.enabled ? (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <QtyControl qty={qty} onChange={(q) => setQty(Math.max(1, Math.min(99, q)))} buttonStyle={buttonStyle} />
        <button onClick={addToCart} className="flex-grow flex items-center justify-center p-3 rounded-xl font-semibold shadow-sm hover:scale-[1.02] transition-all" style={buttonStyle}>
          <ShoppingBag className="w-5 h-5 mr-2" /> Adicionar · {centsToBRL(qty * price)}
        </button>
      </div>
      {isPage && data.whatsapp && interestButton(false)}
    </div>
  ) : data.whatsapp ? interestButton(true) : (
    <p className="text-sm text-center text-gray-500">WhatsApp do estabelecimento não configurado.</p>
  );

  if (isPage) {
    return (
      <div role="dialog" aria-modal="true" aria-label={product.name} className="fixed inset-0 z-50 bg-white flex flex-col">
        <div className="border-b">
          <div className="max-w-5xl mx-auto w-full px-4 py-3 flex items-center justify-between gap-3">
            <button onClick={close} className="flex items-center gap-2 font-medium text-gray-800 min-w-0">
              <ArrowLeft className="w-5 h-5 flex-shrink-0" /> <span className="truncate">{data.name || 'Todos os produtos'}</span>
            </button>
            {canShare && (
              <button onClick={share} data-track="share_product" className="flex-shrink-0 flex items-center gap-1 text-sm font-medium text-gray-800">
                <Share2 className="w-4 h-4" /> Compartilhar
              </button>
            )}
          </div>
        </div>
        <div className="flex-grow overflow-y-auto overscroll-contain">
          <div className="max-w-5xl mx-auto px-4 py-5 grid gap-6 lg:grid-cols-2 lg:gap-10">
            <div className="min-w-0"><ProductGallery photos={photos} name={product.name} /></div>
            <div className="min-w-0 space-y-6">
              {heading}
              {options}
              {specs.length > 0 && (
                <section>
                  <h3 className="font-semibold text-gray-900 mb-1">Detalhes</h3>
                  <dl className="divide-y text-sm">
                    {specs.map((s, i) => (
                      <div key={i} className="flex justify-between gap-4 py-2.5">
                        <dt className="text-gray-600">{s.name}</dt>
                        <dd className="font-medium text-gray-900 text-right">{s.value}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              )}
              {video && <ProductVideo video={video} name={product.name} />}
            </div>
          </div>
        </div>
        <div className="border-t"><div className="max-w-5xl mx-auto w-full p-4"><div className="lg:ml-auto lg:w-1/2 lg:pl-5">{actions}</div></div></div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex justify-center items-end sm:items-center sm:p-4" onClick={close}>
      <div
        role="dialog" aria-modal="true" aria-label={product.name}
        className="bg-white rounded-t-2xl sm:rounded-2xl max-w-md w-full shadow-2xl overflow-hidden relative max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <button onClick={close} aria-label="Fechar" className="absolute top-3 right-3 z-10 p-2 bg-white/90 rounded-full shadow-md hover:bg-white">
          <X className="w-5 h-5" />
        </button>
        {canShare && (
          <button onClick={share} data-track="share_product" aria-label="Compartilhar produto" className="absolute top-3 left-3 z-10 flex items-center gap-1 px-3 py-2 bg-white/90 rounded-full shadow-md hover:bg-white text-sm font-medium text-gray-800">
            <Share2 className="w-4 h-4" /> Compartilhar
          </button>
        )}

        <div className="overflow-y-auto">
          {photos[0] ? (
            <div className="aspect-square max-h-80 w-full bg-gray-100 overflow-hidden">
              <img src={photos[0]} alt={product.name} className="w-full h-full object-cover" />
            </div>
          ) : (
            <div className="h-28 bg-gray-100 flex items-center justify-center"><ImageIcon className="w-12 h-12 text-gray-300" /></div>
          )}
          <div className="p-5 space-y-4">
            {heading}
            {options}
          </div>
        </div>

        <div className="p-4 border-t">{actions}</div>
      </div>
    </div>
  );
}
