import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { UtensilsCrossed, ShoppingBag, CheckCircle2, ArrowLeft, Clock, Truck } from 'lucide-react';
import api from '../services/api';
import TermsCheckbox from '../components/TermsCheckbox';
import PaymentPanel from '../components/billing/PaymentPanel';

const TYPES = [
  { value: 'menu', label: 'Cardápio digital', icon: UtensilsCrossed, desc: 'Para restaurantes, lanchonetes, açaí, food trucks. Pedidos pelo WhatsApp.' },
  { value: 'storefront', label: 'Vitrine digital', icon: ShoppingBag, desc: 'Para lojas e produtos. Catálogo com carrinho e pedidos pelo WhatsApp.' }
];

const onlyDigits = (v) => String(v || '').replace(/\D/g, '');
const brl = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function maskPhone(v) {
  const d = onlyDigits(v).slice(0, 11);
  return d.length > 10 ? d.replace(/^(\d{2})(\d{5})(\d{0,4}).*/, '($1) $2-$3') : d.replace(/^(\d{2})(\d{4})(\d{0,4}).*/, '($1) $2-$3');
}
const maskCep = (v) => onlyDigits(v).slice(0, 8).replace(/^(\d{5})(\d)/, '$1-$2');
const toSlug = (v) => String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').slice(0, 32);

export default function Subscribe() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [prices, setPrices] = useState(null);
  const [type, setType] = useState(params.get('tipo') === 'vitrine' || params.get('tipo') === 'storefront' ? 'storefront' : 'menu');
  const [f, setF] = useState({ name: '', slug: '', email: '', password: '', phone: '' });
  const [addr, setAddr] = useState({ postalCode: '', street: '', number: '', complement: '', district: '', city: '', state: '' });
  const [slugTouched, setSlugTouched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // 'form' -> 'pay' -> 'done' | 'review' (cartão em análise) | 'login'
  const [step, setStep] = useState('form');
  const [autoRenew, setAutoRenew] = useState(false);
  const [publicKey, setPublicKey] = useState('');
  const [tier, setTier] = useState(Number(params.get('plano')) || 30);

  // Planos à venda para o tipo escolhido: [{ tier, price }]. Se o plano marcado
  // não existir para este tipo, usa o primeiro (30 produtos).
  const plansOf = (t) => (Array.isArray(prices?.plans?.[t]) ? prices.plans[t] : []);
  const options = plansOf(type);
  const chosen = options.find(o => o.tier === tier) || options[0] || null;
  const fromPrice = (t) => (plansOf(t).length ? Math.min(...plansOf(t).map(o => o.price)) : null);

  useEffect(() => {
    api.get('/billing/prices').then(r => setPrices(r.data)).catch(() => setPrices({ available: false }));
  }, []);

  const set = (k) => (e) => {
    let v = e.target.value;
    if (k === 'phone') v = maskPhone(v);
    if (k === 'slug') { v = toSlug(v); setSlugTouched(true); }
    setF(prev => ({ ...prev, [k]: v, ...(k === 'name' && !slugTouched ? { slug: toSlug(v) } : {}) }));
  };
  const setA = (k) => (e) => {
    const v = k === 'postalCode' ? maskCep(e.target.value) : k === 'state' ? e.target.value.toUpperCase().slice(0, 2) : e.target.value;
    setAddr(prev => ({ ...prev, [k]: v }));
    // Busca o endereço assim que o CEP estiver completo.
    if (k === 'postalCode' && onlyDigits(v).length === 8) lookupCep(onlyDigits(v));
  };

  // Preenche o endereço pelo CEP (ViaCEP). Falhou? O cliente digita.
  const lookupCep = async (cep) => {
    if (!cep || cep.length !== 8) return;
    try {
      const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
      const d = await r.json();
      if (!d.erro) {
        setAddr(prev => ({ ...prev, street: d.logradouro || prev.street, district: d.bairro || prev.district, city: d.localidade || prev.city, state: d.uf || prev.state }));
      }
    } catch { /* digita manualmente */ }
  };

  const payload = () => ({
    profileType: type,
    name: f.name.trim(),
    slug: f.slug,
    email: f.email.trim(),
    password: f.password,
    phone: onlyDigits(f.phone),
    shipping: { ...addr, postalCode: onlyDigits(addr.postalCode) },
    tier: chosen?.tier || 30,
    acceptTerms: true // o formulário só envia com o checkbox marcado
  });

  // Só confere os dados. A conta é criada depois do pagamento aprovado.
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (f.password.length < 8) return setError('A senha precisa ter pelo menos 8 caracteres.');
    setLoading(true);
    try {
      const { data } = await api.post('/billing/checkout/check', payload());
      setPublicKey(data.publicKey || '');
      setStep('pay');
      window.scrollTo(0, 0);
    } catch (err) {
      setError(err.response?.data?.message || 'Não foi possível continuar. Verifique a internet e tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  const paid = (r) => {
    if (r.login) return setStep('login');
    localStorage.setItem('token', r.token);
    localStorage.setItem('user', JSON.stringify(r.user));
    setAutoRenew(r.autoRenew);
    setStep('done');
  };

  const input = 'w-full px-4 py-2.5 rounded-lg border border-gray-300 focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none';
  const label = 'block text-sm font-medium text-gray-700 mb-1';

  const product = type === 'menu' ? 'cardápio' : 'vitrine';

  if (step === 'pay') {
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 py-10 px-4">
        <div className="bg-white rounded-2xl shadow-xl max-w-md mx-auto p-6 sm:p-8 space-y-5">
          <button type="button" onClick={() => setStep('form')} className="text-sm text-gray-600 inline-flex items-center gap-1 hover:underline">
            <ArrowLeft className="w-4 h-4" /> Voltar e corrigir os dados
          </button>
          <div>
            <h1 className="text-xl font-bold text-gray-900">Como você quer pagar?</h1>
            <p className="text-sm text-gray-600 mt-1">{f.name.trim()} · até {chosen?.tier} produtos · <strong>{brl(chosen?.price)}/mês</strong></p>
          </div>
          <PaymentPanel
            amount={chosen?.price}
            publicKey={publicKey}
            createPix={() => api.post('/billing/checkout/pix', payload()).then(r => r.data)}
            checkPix={(p) => api.post(`/billing/checkout/${p.checkoutId}/status`, { key: p.key }).then(r => r.data)}
            payCard={async (card) => {
              const { data } = await api.post('/billing/checkout/card', { ...payload(), card });
              if (data.status === 'done') paid(data); else setStep('review');
            }}
            onPaid={paid}
          />
          <p className="text-xs text-gray-500 text-center">Sua conta é criada assim que o pagamento for aprovado.</p>
        </div>
      </div>
    );
  }

  if (step !== 'form') {
    const view = {
      done: { icon: CheckCircle2, color: 'text-green-600', title: 'Pagamento confirmado!', text: `Sua conta está criada e seu link já funciona. Agora é só montar ${type === 'menu' ? 'o cardápio' : 'a vitrine'}.` },
      review: { icon: Clock, color: 'text-amber-500', title: 'Pagamento em análise', text: 'O cartão está analisando a compra. Sua conta é criada assim que for aprovada, e avisamos por e-mail. Não precisa pagar de novo.' },
      login: { icon: CheckCircle2, color: 'text-green-600', title: 'Pagamento confirmado!', text: 'Já existe uma conta com este e-mail. Entre com a senha dela para acessar o painel.' }
    }[step];
    return (
      <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-8 text-center space-y-4">
          <view.icon className={`w-14 h-14 mx-auto ${view.color}`} />
          <h1 className="text-xl font-bold text-gray-900">{view.title}</h1>
          <p className="text-gray-600">{view.text}</p>
          {step === 'done' && (
            <>
              <p className="text-sm text-gray-500">{autoRenew ? 'A renovação no cartão é automática.' : 'Avisamos por e-mail antes de vencer. Você renova pelo painel, na aba Plano.'}</p>
              <p className="text-sm text-gray-500 flex items-center justify-center gap-1"><Truck className="w-4 h-4" /> Sua tag será enviada para o endereço informado.</p>
              <button onClick={() => navigate('/admin')} className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold">
                Montar {type === 'menu' ? 'meu' : 'minha'} {product}
              </button>
            </>
          )}
          {step === 'login' && <Link to="/login" className="block w-full py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold">Entrar</Link>}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 py-10 px-4">
      <div className="bg-white rounded-2xl shadow-xl max-w-xl mx-auto p-6 sm:p-8">
        <div className="flex flex-col items-center mb-6">
          <img src="/logo.svg" alt="Adapter Cards" className="h-14 w-auto mb-3" />
          <h1 className="text-2xl font-bold text-gray-900 text-center">Assine e comece hoje</h1>
          <p className="text-gray-600 text-sm text-center mt-1">Seu link funciona na hora. A tag NFC chega depois no seu endereço.</p>
        </div>

        {prices && prices.available === false && (
          <p className="mb-4 text-sm bg-amber-50 border border-amber-200 text-amber-800 rounded-lg p-3">As assinaturas estão indisponíveis no momento. Tente novamente mais tarde.</p>
        )}

        <form onSubmit={submit} className="space-y-6">
          <div className="grid sm:grid-cols-2 gap-3">
            {TYPES.map(t => (
              <button type="button" key={t.value} onClick={() => setType(t.value)}
                className={`text-left p-4 rounded-xl border-2 transition-all ${type === t.value ? 'border-blue-600 bg-blue-50' : 'border-gray-200 hover:border-gray-300'}`}>
                <t.icon className={`w-6 h-6 mb-2 ${type === t.value ? 'text-blue-600' : 'text-gray-500'}`} />
                <p className="font-semibold text-gray-900">{t.label}</p>
                <p className="text-xs text-gray-500 mt-1">{t.desc}</p>
                {fromPrice(t.value) !== null && <p className="mt-2 font-bold text-gray-900"><span className="text-xs font-normal text-gray-500">a partir de </span>{brl(fromPrice(t.value))}<span className="text-xs font-normal text-gray-500">/mês</span></p>}
              </button>
            ))}
          </div>

          {options.length > 1 && (
            <section className="space-y-2">
              <h2 className="font-semibold text-gray-800">Quantos produtos você vai cadastrar?</h2>
              <div className="grid grid-cols-3 gap-2">
                {options.map(o => (
                  <button type="button" key={o.tier} onClick={() => setTier(o.tier)} aria-pressed={chosen?.tier === o.tier}
                    className={`p-3 rounded-xl border-2 text-center transition-all ${chosen?.tier === o.tier ? 'border-blue-600 bg-blue-50' : 'border-gray-200 hover:border-gray-300'}`}>
                    <p className="text-sm font-semibold text-gray-900">Até {o.tier}</p>
                    <p className="text-xs text-gray-500">produtos</p>
                    <p className="mt-1 font-bold text-gray-900 text-sm">{brl(o.price)}<span className="block text-xs font-normal text-gray-500">por mês</span></p>
                  </button>
                ))}
              </div>
              <p className="text-xs text-gray-500">Dá para mudar de plano depois, pelo painel.</p>
            </section>
          )}

          <section className="space-y-3">
            <h2 className="font-semibold text-gray-800">Seu estabelecimento</h2>
            <div>
              <label htmlFor="subscribe-1" className={label}>Nome do estabelecimento</label>
              <input id="subscribe-1" className={input} value={f.name} onChange={set('name')} required maxLength={80} placeholder="Ex: Lanchonete do João" />
            </div>
            <div>
              <label htmlFor="subscribe-2" className={label}>Seu link</label>
              <div className="flex items-center border border-gray-300 rounded-lg overflow-hidden focus-within:ring-2 focus-within:ring-blue-500">
                <span className="px-3 py-2.5 bg-gray-50 text-gray-500 text-sm border-r whitespace-nowrap">{window.location.host}/</span>
                <input id="subscribe-2" className="w-full px-3 py-2.5 outline-none" value={f.slug} onChange={set('slug')} required minLength={3} placeholder="lanchonete-do-joao" />
              </div>
            </div>
            <div>
              <label htmlFor="subscribe-3" className={label}>WhatsApp (recebe os pedidos)</label>
              <input id="subscribe-3" className={input} value={f.phone} onChange={set('phone')} required inputMode="tel" placeholder="(21) 99999-9999" />
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="font-semibold text-gray-800">Acesso ao painel</h2>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="subscribe-4" className={label}>E-mail</label>
                <input id="subscribe-4" type="email" className={input} value={f.email} onChange={set('email')} required placeholder="voce@email.com" />
              </div>
              <div>
                <label htmlFor="subscribe-5" className={label}>Senha</label>
                <input id="subscribe-5" type="password" className={input} value={f.password} onChange={set('password')} required minLength={8} placeholder="Mínimo 8 caracteres" />
              </div>
            </div>
          </section>

          <section className="space-y-3">
            <h2 className="font-semibold text-gray-800 flex items-center gap-2"><Truck className="w-4 h-4" /> Endereço para envio da tag</h2>
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-1">
                <label htmlFor="subscribe-6" className={label}>CEP</label>
                <input id="subscribe-6" className={input} value={addr.postalCode} onChange={setA('postalCode')} required inputMode="numeric" placeholder="00000-000" />
              </div>
              <div className="col-span-2">
                <label htmlFor="subscribe-7" className={label}>Rua</label>
                <input id="subscribe-7" className={input} value={addr.street} onChange={setA('street')} required maxLength={120} />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label htmlFor="subscribe-8" className={label}>Número</label>
                <input id="subscribe-8" className={input} value={addr.number} onChange={setA('number')} required maxLength={20} />
              </div>
              <div className="col-span-2">
                <label htmlFor="subscribe-9" className={label}>Complemento</label>
                <input id="subscribe-9" className={input} value={addr.complement} onChange={setA('complement')} maxLength={80} placeholder="Opcional" />
              </div>
            </div>
            <div className="grid grid-cols-6 gap-3">
              <div className="col-span-6 sm:col-span-2">
                <label htmlFor="subscribe-10" className={label}>Bairro</label>
                <input id="subscribe-10" className={input} value={addr.district} onChange={setA('district')} required maxLength={80} />
              </div>
              <div className="col-span-4 sm:col-span-3">
                <label htmlFor="subscribe-11" className={label}>Cidade</label>
                <input id="subscribe-11" className={input} value={addr.city} onChange={setA('city')} required maxLength={80} />
              </div>
              <div className="col-span-2 sm:col-span-1">
                <label htmlFor="subscribe-12" className={label}>UF</label>
                <input id="subscribe-12" className={input} value={addr.state} onChange={setA('state')} required maxLength={2} placeholder="RJ" />
              </div>
            </div>
          </section>

          <TermsCheckbox />

          {error && <p className="text-sm text-red-600">{error}</p>}

          <button type="submit" disabled={loading || prices?.available === false}
            className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold disabled:opacity-60">
            {loading ? 'Conferindo...' : `Continuar para o pagamento${chosen ? ` (${brl(chosen.price)}/mês)` : ''}`}
          </button>
          <p className="text-xs text-gray-500 text-center">Pix ou cartão, sem sair do site. Sem fidelidade.</p>
        </form>

        <p className="mt-6 text-center text-sm text-gray-600">Já tem conta? <Link to="/login" className="text-blue-600 hover:underline">Entrar</Link></p>
      </div>
    </div>
  );
}
