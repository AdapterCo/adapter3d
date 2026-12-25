import { useEffect, useRef, useState } from 'react';
import { Lock } from 'lucide-react';

const SDK_URL = 'https://sdk.mercadopago.com/js/v2';
let sdkPromise = null;

function loadSdk() {
  if (window.MercadoPago) return Promise.resolve();
  if (!sdkPromise) {
    sdkPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = SDK_URL;
      s.onload = resolve;
      s.onerror = () => { sdkPromise = null; s.remove(); reject(new Error('sdk')); };
      document.head.appendChild(s);
    });
  }
  return sdkPromise;
}

const onlyDigits = (v) => String(v || '').replace(/\D/g, '');
function maskDocument(v) {
  const d = onlyDigits(v).slice(0, 14);
  if (d.length <= 11) return d.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3}\.\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, (m, a, b, off) => (off >= 8 ? `${a}-${b}` : m));
  return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{0,2})$/, '$1.$2.$3/$4-$5');
}

const FIELDS = [
  ['cardNumber', 'mp-card-number', '0000 0000 0000 0000'],
  ['expirationDate', 'mp-card-expiration', 'MM/AA'],
  ['securityCode', 'mp-card-cvv', 'CVV']
];

// Formulário de cartão. Número, validade e CVV são campos do próprio Mercado
// Pago (iframes): nem esta página nem o nosso servidor enxergam o cartão, só os
// tokens. São dois porque cada token só pode ser usado uma vez: um paga o
// primeiro mês, o outro liga a renovação.
export default function CardForm({ publicKey, busy, submitLabel, onSubmit }) {
  const mpRef = useRef(null);
  const methodRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [name, setName] = useState('');
  const [doc, setDoc] = useState('');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    const mounted = [];
    loadSdk().then(() => {
      if (!alive) return;
      const mp = new window.MercadoPago(publicKey, { locale: 'pt-BR' });
      mpRef.current = mp;
      for (const [type, id, placeholder] of FIELDS) {
        const field = mp.fields.create(type, { placeholder, style: { fontSize: '16px', height: '100%' } });
        field.mount(id);
        mounted.push(field);
        if (type === 'cardNumber') {
          // Bandeira e banco emissor vêm dos primeiros dígitos.
          field.on('binChange', async ({ bin }) => {
            methodRef.current = null;
            if (!bin) return;
            methodRef.current = mp.getPaymentMethods({ bin })
              .then(r => r.results?.find(m => m.payment_type_id === 'credit_card') || null)
              .catch(() => null);
          });
        }
      }
      setReady(true);
    }).catch(() => { if (alive) setError('Não foi possível carregar o formulário de cartão. Verifique a internet ou bloqueador de anúncios, ou pague com Pix.'); });
    return () => {
      alive = false;
      mounted.forEach(f => { try { f.unmount(); } catch { /* já removido */ } });
    };
  }, [publicKey]);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const document = onlyDigits(doc);
    if (document.length !== 11 && document.length !== 14) return setError('Informe o CPF ou CNPJ do titular do cartão.');
    setWorking(true);
    try {
      const method = await methodRef.current;
      if (!method) throw new Error('Confira o número do cartão. Só aceitamos cartão de crédito.');
      const holder = { cardholderName: name.trim(), identificationType: document.length === 14 ? 'CNPJ' : 'CPF', identificationNumber: document };
      const make = async () => {
        const t = await mpRef.current.fields.createCardToken(holder).catch(() => null);
        if (!t?.id) throw new Error('Confira o número, a validade e o código do cartão.');
        return t.id;
      };
      const token = await make();
      const recurringToken = await make();
      await onSubmit({
        token, recurringToken, document,
        paymentMethodId: method.id,
        issuerId: method.issuer?.id ? String(method.issuer.id) : '',
        deviceId: window.MP_DEVICE_SESSION_ID || ''
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setWorking(false);
    }
  };

  const box = 'w-full h-11 px-4 rounded-lg border border-gray-300 bg-white';
  const label = 'block text-sm font-medium text-gray-700 mb-1';
  const disabled = !ready || working || busy;

  return (
    <form onSubmit={submit} className="space-y-3">
      <div>
        <span className={label}>Número do cartão de crédito</span>
        <div id="mp-card-number" className={box} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div><span className={label}>Validade</span><div id="mp-card-expiration" className={box} /></div>
        <div><span className={label}>Código de segurança</span><div id="mp-card-cvv" className={box} /></div>
      </div>
      <div>
        <label className={label} htmlFor="card-holder">Nome impresso no cartão</label>
        <input id="card-holder" className={box} value={name} onChange={e => setName(e.target.value)} required maxLength={60} autoComplete="cc-name" />
      </div>
      <div>
        <label className={label} htmlFor="card-document">CPF ou CNPJ do titular</label>
        <input id="card-document" className={box} value={doc} onChange={e => setDoc(maskDocument(e.target.value))} required inputMode="numeric" />
      </div>
      {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
      <button type="submit" disabled={disabled} className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold disabled:opacity-60">
        {working || busy ? 'Processando...' : ready ? submitLabel : 'Carregando...'}
      </button>
      <p className="text-xs text-gray-500 flex items-center justify-center gap-1"><Lock className="w-3 h-3" /> Os dados do cartão vão direto para o Mercado Pago.</p>
    </form>
  );
}
