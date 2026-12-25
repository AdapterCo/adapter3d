import { useEffect, useRef, useState } from 'react';
import { QrCode, CreditCard, Copy, Check, RefreshCw } from 'lucide-react';
import QRCode from 'react-qr-code';
import CardForm from './CardForm';

const POLL_MS = 5000;
const brl = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const messageOf = (err, fallback) => err.response?.data?.message || fallback;

// Pix ou cartão dentro da página.
//   createPix()   -> { pix: { qrCode, expiresAt }, amount, ... }
//   checkPix(p)   -> { status: 'waiting' | 'done' | 'expired' | 'rejected', message }
//   payCard(card) -> chamada própria de quem usa (trata o resultado)
//   onPaid(res)   -> Pix confirmado
export default function PaymentPanel({ amount, publicKey, allowPix = true, cardNote, cardLabel, createPix, checkPix, payCard, onPaid }) {
  const [method, setMethod] = useState(allowPix ? 'pix' : 'card');
  const [pix, setPix] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const handlers = useRef({ checkPix, onPaid });
  useEffect(() => { handlers.current = { checkPix, onPaid }; });

  // Consulta o pagamento enquanto o QR Code estiver na tela.
  useEffect(() => {
    if (!pix) return undefined;
    let alive = true;
    let timer;
    const tick = async () => {
      let res = null;
      try { res = await handlers.current.checkPix(pix); } catch (err) {
        if (err.response?.status === 404) res = { status: 'expired', message: messageOf(err, '') };
        // Falha de rede: tenta de novo na próxima volta.
      }
      if (!alive) return;
      if (res?.status === 'done') return handlers.current.onPaid(res);
      if (res?.status === 'expired' || res?.status === 'rejected') {
        setPix(null);
        setError(res.message || 'O QR Code venceu. Gere um novo.');
        return;
      }
      timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    return () => { alive = false; clearTimeout(timer); };
  }, [pix]);

  const generate = async () => {
    setBusy(true); setError(''); setCopied(false);
    try { setPix(await createPix()); }
    catch (err) { setError(messageOf(err, 'Não foi possível gerar o Pix. Tente novamente.')); }
    finally { setBusy(false); }
  };

  const card = async (data) => {
    setBusy(true); setError('');
    try { await payCard(data); }
    catch (err) { throw new Error(messageOf(err, 'Sem resposta do servidor. Confira seu e-mail antes de tentar de novo, para não pagar duas vezes.'), { cause: err }); }
    finally { setBusy(false); }
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(pix.pix.qrCode); setCopied(true); setTimeout(() => setCopied(false), 2500); }
    catch { setError('Não foi possível copiar. Selecione o código e copie manualmente.'); }
  };

  const tab = (id, Icon, text) => (
    <button type="button" onClick={() => { setMethod(id); setError(''); }} aria-pressed={method === id} disabled={busy}
      className={`flex items-center justify-center gap-2 p-3 rounded-xl border-2 font-semibold ${method === id ? 'border-blue-600 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-700 hover:border-gray-300'}`}>
      <Icon className="w-5 h-5" /> {text}
    </button>
  );

  return (
    <div className="space-y-4">
      {allowPix && publicKey && (
        <div className="grid grid-cols-2 gap-2">
          {tab('pix', QrCode, 'Pix')}
          {tab('card', CreditCard, 'Cartão')}
        </div>
      )}

      {method === 'pix' && !pix && (
        <div className="space-y-3">
          <p className="text-sm text-gray-600">Paga {brl(amount)} por 1 mês. Avisamos por e-mail antes de vencer, e você gera um novo Pix no painel.</p>
          <button type="button" onClick={generate} disabled={busy} className="w-full py-3 bg-green-600 hover:bg-green-700 text-white rounded-lg font-semibold disabled:opacity-60">
            {busy ? 'Gerando...' : `Gerar Pix de ${brl(amount)}`}
          </button>
        </div>
      )}

      {method === 'pix' && pix && (
        <div className="space-y-3 text-center">
          <p className="font-semibold text-gray-900">Pague {brl(pix.amount)} pelo app do seu banco</p>
          <div className="inline-block p-3 bg-white border rounded-xl"><QRCode value={pix.pix.qrCode} size={208} /></div>
          <button type="button" onClick={copy} className="w-full flex items-center justify-center gap-2 py-3 border rounded-lg font-medium text-gray-800 hover:bg-gray-50">
            {copied ? <><Check className="w-4 h-4 text-green-600" /> Código copiado</> : <><Copy className="w-4 h-4" /> Copiar código Pix</>}
          </button>
          <textarea readOnly value={pix.pix.qrCode} onFocus={e => e.target.select()} rows={2} aria-label="Código Pix copia e cola" className="w-full text-xs text-gray-500 border rounded-lg p-2 resize-none" />
          <p className="text-sm text-gray-600 flex items-center justify-center gap-2" role="status">
            <RefreshCw className="w-4 h-4 animate-spin" /> Aguardando o pagamento. Esta tela atualiza sozinha.
          </p>
          <p className="text-xs text-gray-500">Válido até {new Date(pix.pix.expiresAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.</p>
        </div>
      )}

      {method === 'card' && publicKey && (
        <div className="space-y-3">
          <p className="text-sm text-gray-600">{cardNote || `Cobra ${brl(amount)} agora e renova sozinho todo mês. Cancele quando quiser pelo painel.`}</p>
          <CardForm publicKey={publicKey} busy={busy} submitLabel={cardLabel || `Pagar ${brl(amount)}`} onSubmit={card} />
        </div>
      )}

      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
    </div>
  );
}
