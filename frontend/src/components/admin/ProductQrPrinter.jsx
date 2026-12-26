import { useImperativeHandle, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import QRCode from 'react-qr-code';
import { productQrUrl } from '../../utils/productLink';
import { toastError } from '../../services/feedback';

const escapeHtml = (s) => String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Desenha os QRs fora da tela e abre a folha de impressão: um produto ocupa a
// folha; vários saem em duas colunas para recortar. Sem preço, que muda.
export default function ProductQrPrinter({ data, ref }) {
  const [list, setList] = useState([]);
  const box = useRef(null);

  useImperativeHandle(ref, () => ({
    print(products) {
      flushSync(() => setList(products));
      const svgs = [...box.current.querySelectorAll('svg')].map(svg => svg.outerHTML);
      const win = window.open('', '_blank', 'width=800,height=900');
      if (!win) return toastError('Permita pop-ups deste site no navegador para imprimir o QR Code.');
      const store = escapeHtml(data.name);
      const cards = products.map((p, i) => `
        <div class="card">
          <p class="store">${store}</p>
          <p class="name">${escapeHtml(p.name)}</p>
          <div class="qr">${svgs[i]}</div>
          <p class="hint">Aponte a câmera do celular<br>e veja fotos, preço e detalhes</p>
        </div>`).join('');
      win.document.write(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>QR dos produtos - ${store}</title>
<style>
  @page { size: A4; margin: 10mm; }
  body { margin: 0; font-family: Arial, Helvetica, sans-serif; color: #111; }
  .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8mm; }
  .card { border: 1px dashed #bbb; border-radius: 10px; padding: 8mm; text-align: center; break-inside: avoid; }
  .store { margin: 0; font-size: 13px; color: #555; }
  .name { margin: 2mm 0 4mm; font-size: 20px; font-weight: bold; overflow-wrap: anywhere; }
  .qr svg { width: 55mm; height: 55mm; }
  .hint { margin: 4mm 0 0; font-size: 13px; line-height: 1.4; }
  .single { grid-template-columns: 1fr; }
  .single .card { padding: 15mm; }
  .single .store { font-size: 20px; }
  .single .name { font-size: 38px; margin: 4mm 0 10mm; }
  .single .qr svg { width: 110mm; height: 110mm; }
  .single .hint { font-size: 24px; margin-top: 10mm; }
</style></head><body><div class="grid${products.length === 1 ? ' single' : ''}">${cards}</div>
<script>window.onload = function () { window.focus(); window.print(); };</script></body></html>`);
      win.document.close();
    }
  }));

  return (
    <div ref={box} aria-hidden="true" style={{ position: 'absolute', left: '-10000px', top: 0 }}>
      {list.map(p => <QRCode key={p._id} value={productQrUrl(data.id, p._id)} size={256} level="M" />)}
    </div>
  );
}
