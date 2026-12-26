import { useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Loader2, Nfc, Plus, QrCode, Star, Trash2 } from 'lucide-react';
import api from '../../services/api';
import { toastError } from '../../services/feedback';
import { parseVideo } from '../../utils/video';
import { PRODUCT_TYPES, exampleFor, missingFields, storeFields } from './productFields';

const MAX_GALLERY = 8; // além da foto principal
const MAX_SPECS = 20;

// Mais fotos, vídeo, detalhes e QR do produto. onChange recebe um patch ou
// uma função (produto atual -> patch), para não desfazer edições durante o envio.
export default function ProductPageEditor({ product, products, isMenu, onChange, onPrintQr, onWriteTag }) {
  const gallery = product.gallery || [];
  const specs = product.specs || [];
  const filled = gallery.length + specs.length + (product.video ? 1 : 0);
  const [open, setOpen] = useState(false);
  const [sending, setSending] = useState(0);
  const [typeId, setTypeId] = useState('');
  const fileRef = useRef(null);
  const input = 'px-2 py-1.5 border rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500 bg-white';
  const badVideo = product.video && !parseVideo(product.video);

  const addPhotos = async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    const room = MAX_GALLERY - gallery.length + (product.image ? 0 : 1);
    if (files.length > room) toastError(`Cabem só mais ${room} foto${room === 1 ? '' : 's'} neste produto. As outras não foram enviadas.`);
    const list = files.slice(0, room);
    setSending(list.length);
    for (const file of list) {
      const form = new FormData();
      form.append('image', file);
      try {
        const res = await api.post('/upload', form, { headers: { 'Content-Type': 'multipart/form-data' } });
        // Sem foto principal, a primeira enviada vira a principal.
        onChange(p => (p.image ? { gallery: [...(p.gallery || []), res.data.url] } : { image: res.data.url }));
      } catch (err) {
        toastError(err.response?.data?.message || `Não foi possível enviar ${file.name}. Tente de novo.`);
      }
      setSending(n => n - 1);
    }
  };

  const makeMain = (url) => onChange(p => ({ image: url, gallery: (p.gallery || []).map(u => (u === url ? p.image : u)).filter(Boolean) }));
  const setSpec = (i, patch) => onChange({ specs: specs.map((s, j) => (j === i ? { ...s, ...patch } : s)) });

  // Sugestões: primeiro o que a própria loja já usa, depois o tipo escolhido.
  const room = MAX_SPECS - specs.length;
  const type = PRODUCT_TYPES.find(t => t.id === typeId);
  const fromStore = missingFields(storeFields(products, product._id), specs);
  const fromType = missingFields(type ? type.fields.map(([n]) => n) : [], specs);
  const addFields = (names) => onChange({ specs: [...specs, ...names.slice(0, room).map(name => ({ name, value: '' }))] });
  const suggestions = (title, names) => (
    <div>
      <p className="text-xs text-gray-600 mb-1.5">{title}</p>
      <div className="flex flex-wrap gap-1.5">
        {names.map(n => <button key={n} type="button" onClick={() => addFields([n])} className="text-xs px-2.5 py-1.5 rounded-lg border hover:bg-gray-50">+ {n}</button>)}
        {names.length > 1 && <button type="button" onClick={() => addFields(names)} className="text-xs px-2.5 py-1.5 rounded-lg text-blue-600 font-medium hover:underline">Adicionar todos</button>}
      </div>
    </div>
  );

  return (
    <div className="border rounded-lg bg-white">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="w-full flex items-center justify-between px-3 py-2 text-sm font-medium text-gray-700 text-left">
        <span>Fotos, vídeo, detalhes, QR e NFC {filled > 0 && <span className="text-gray-600 font-normal">({filled})</span>}</span>
        {open ? <ChevronUp className="w-4 h-4 flex-shrink-0" /> : <ChevronDown className="w-4 h-4 flex-shrink-0" />}
      </button>
      {open && (
        <div className="px-3 pb-3 space-y-5">
          <p className="text-xs text-gray-500">Com mais fotos, vídeo ou detalhes, o produto ganha uma página inteira, com carrossel e botão para o WhatsApp.</p>

          <div>
            <p className="text-sm font-medium text-gray-800 mb-2">Mais fotos <span className="font-normal text-gray-500">({gallery.length} de {MAX_GALLERY})</span></p>
            <div className="flex flex-wrap gap-2">
              {gallery.map(url => (
                <div key={url} className="w-20">
                  <img src={url} alt="" className="w-20 h-20 rounded-lg object-cover border" />
                  <div className="flex justify-between mt-1">
                    <button type="button" onClick={() => makeMain(url)} aria-label="Usar como foto principal" title="Usar como foto principal" className="p-1 text-gray-500 hover:text-amber-600"><Star className="w-4 h-4" /></button>
                    <button type="button" onClick={() => onChange(p => ({ gallery: (p.gallery || []).filter(u => u !== url) }))} aria-label="Remover foto" title="Remover foto" className="p-1 text-red-500 hover:bg-red-100 rounded"><Trash2 className="w-4 h-4" /></button>
                  </div>
                </div>
              ))}
              {(gallery.length < MAX_GALLERY || sending > 0) && (
                <button type="button" onClick={() => fileRef.current?.click()} disabled={sending > 0} className="w-20 h-20 rounded-lg border-2 border-dashed border-gray-300 hover:border-blue-500 text-gray-600 text-xs flex flex-col items-center justify-center gap-1">
                  {sending > 0 ? <><Loader2 className="w-5 h-5 animate-spin" /> {sending}</> : <><Plus className="w-5 h-5" /> Fotos</>}
                </button>
              )}
            </div>
            <input ref={fileRef} type="file" multiple accept="image/*" className="hidden" aria-label="Enviar mais fotos" onChange={addPhotos} />
          </div>

          <label className="block text-sm font-medium text-gray-800">
            Vídeo do YouTube ou do Instagram
            <input type="url" value={product.video || ''} maxLength={300} onChange={(e) => onChange({ video: e.target.value })} placeholder="Cole o link do vídeo" aria-invalid={!!badVideo} className={`${input} w-full mt-1 font-normal ${badVideo ? 'border-red-400' : ''}`} />
            {badVideo && <span className="block text-xs text-red-600 font-normal mt-1">Este link não é de um vídeo. Abra o vídeo no YouTube ou no Instagram, toque em Compartilhar e copie o link.</span>}
          </label>

          <div className="space-y-2">
            <p className="text-sm font-medium text-gray-800">Detalhes do produto</p>
            {specs.map((s, i) => (
              <div key={i} className="flex items-center gap-2">
                <input className={`${input} w-2/5 min-w-0`} value={s.name || ''} maxLength={40} aria-label="Nome do campo" placeholder="Nome do campo" onChange={(e) => setSpec(i, { name: e.target.value })} />
                <input className={`${input} flex-grow min-w-0`} value={s.value || ''} maxLength={120} aria-label={`Valor de ${s.name || 'campo'}`} placeholder={exampleFor(s.name, type) ? `Ex.: ${exampleFor(s.name, type)}` : 'Valor'} onChange={(e) => setSpec(i, { value: e.target.value })} />
                <button type="button" onClick={() => onChange({ specs: specs.filter((_, j) => j !== i) })} aria-label="Remover linha" className="p-1 text-gray-400 hover:text-red-500"><Trash2 className="w-4 h-4" /></button>
              </div>
            ))}
            {room > 0 && (
              <div className="space-y-3 pt-1">
                {fromStore.length > 0 && suggestions('Campos que você já usa na loja', fromStore)}
                <div className="space-y-2">
                  <label className="block text-xs text-gray-600">
                    {fromStore.length > 0 ? 'Ou veja sugestões por tipo de produto' : 'O que você está cadastrando?'}
                    <select value={typeId} onChange={(e) => setTypeId(e.target.value)} className={`${input} block w-full sm:w-72 mt-1 text-gray-900`}>
                      <option value="">Escolha o tipo de produto</option>
                      {PRODUCT_TYPES.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                  </label>
                  {fromType.length > 0 && suggestions('Toque para adicionar', fromType)}
                </div>
                <button type="button" onClick={() => addFields([''])} className="text-xs px-2.5 py-1.5 rounded-lg border hover:bg-gray-50">+ Criar outro campo</button>
              </div>
            )}
            {specs.some(s => s.name && !s.value) && <p className="text-xs text-gray-500">Campos sem valor não aparecem para o cliente.</p>}
          </div>

          <div>
            <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onPrintQr} className="px-3 py-2 rounded-lg border text-sm font-medium inline-flex items-center gap-2 hover:bg-gray-50"><QrCode className="w-4 h-4" /> Imprimir QR deste produto</button>
            <button type="button" onClick={onWriteTag} className="px-3 py-2 rounded-lg border text-sm font-medium inline-flex items-center gap-2 hover:bg-gray-50"><Nfc className="w-4 h-4" /> Gravar tag NFC deste produto</button>
            </div>
            <p className="text-xs text-gray-500 mt-1">{isMenu ? 'Na mesa, no balcão ou no cartaz do prato, o cliente abre direto neste item.' : 'Dentro da loja, use a tag ou o QR na etiqueta ou na prateleira. No vidro da vitrine use o QR: a tag só lê com o celular encostado.'} Salve o produto antes de usar.</p>
          </div>
        </div>
      )}
    </div>
  );
}
