import { useCallback, useEffect, useState } from 'react';
import { CreditCard, RefreshCw, Truck, CheckCircle2, AlertTriangle, Clock } from 'lucide-react';
import api from '../../services/api';
import PaymentPanel from '../billing/PaymentPanel';
import { askConfirm } from '../../services/feedback';

const brl = (n) => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—');

const STATUS = {
  active: { label: 'Ativa', cls: 'bg-green-100 text-green-800', icon: CheckCircle2 },
  paused: { label: 'Renovação pausada', cls: 'bg-amber-100 text-amber-800', icon: AlertTriangle },
  cardFailed: { label: 'Cobrança não aprovada', cls: 'bg-amber-100 text-amber-800', icon: AlertTriangle },
  legacy: { label: 'Conta antiga (sem cobrança)', cls: 'bg-blue-100 text-blue-800', icon: CheckCircle2 },
  pending: { label: 'Aguardando pagamento', cls: 'bg-amber-100 text-amber-800', icon: Clock },
  expired: { label: 'Vencida', cls: 'bg-red-100 text-red-800', icon: AlertTriangle },
  canceled: { label: 'Cancelada', cls: 'bg-gray-200 text-gray-700', icon: AlertTriangle }
};

const SHIPPING = {
  pending: 'Sua tag está sendo preparada para envio.',
  sent: 'Sua tag foi enviada.'
};

export default function PlanTab({ onServerUpdate }) {
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [payTier, setPayTier] = useState(null); // plano sendo pago (tela aberta)

  const load = useCallback(async () => {
    try {
      const res = await api.get('/billing/me');
      setInfo(res.data);
      setError('');
      return res.data;
    } catch (err) {
      setError(err.response?.data?.message || 'Erro ao carregar o plano.');
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  // Carregamento de dados ao montar/mudar filtro (padrão de busca de dados).
  useEffect(() => { load(); }, [load]); // eslint-disable-line react-hooks/set-state-in-effect

  // Pagamento confirmado: fecha a tela de pagamento e recarrega a situação.
  const paid = async (tier, message) => {
    setPayTier(null);
    setMsg(message || 'Pagamento confirmado! Seu perfil está no ar.');
    const fresh = await load();
    // Atualiza também o aviso "fora do ar" no topo do painel.
    onServerUpdate?.({ productLimit: fresh?.tier ?? tier, ...(fresh ? { subscriptionState: fresh } : {}) });
  };

  const cancel = async () => {
    if (!await askConfirm({ title: 'Cancelar a renovação automática?', text: 'Seu perfil sai do ar quando o período pago terminar.', confirm: 'Cancelar renovação', danger: true })) return;
    setBusy(true); setError(''); setMsg('');
    try {
      const res = await api.post('/billing/cancel');
      setMsg(res.data.message);
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Não foi possível cancelar agora.');
    } finally { setBusy(false); }
  };

  // Troca de plano (quantidade de produtos).
  const changePlan = async (opt) => {
    const up = opt.tier > info.tier;
    // Aumentar = pagar um mês do plano maior.
    if (up) {
      setError(''); setMsg('');
      setPayTier(opt.tier);
      return;
    }
    const ok = await askConfirm({
      title: `Mudar para o plano de até ${opt.tier} produtos?`,
      text: info.hasSubscription
        ? `Passa a custar ${brl(opt.price)}/mês a partir da próxima cobrança. O limite menor já vale agora.`
        : `O plano custa ${brl(opt.price)}/mês.`,
      confirm: 'Mudar de plano'
    });
    if (!ok) return;
    setBusy(true); setError(''); setMsg('');
    try {
      const res = await api.post('/billing/plan', { tier: opt.tier });
      setMsg(res.data.message);
      onServerUpdate?.({ productLimit: res.data.tier });
      await load();
    } catch (err) {
      setError(err.response?.data?.message || 'Não foi possível mudar o plano agora.');
    } finally { setBusy(false); }
  };

  if (loading) return <p className="text-gray-500">Carregando plano...</p>;
  if (!info) return <p className="text-red-600">{error}</p>;
  if (!info.required) return <p className="text-gray-600">Este tipo de perfil não tem mensalidade.</p>;

  const st = info.paused ? STATUS.paused : info.cardFailed ? STATUS.cardFailed : STATUS[info.status] || STATUS.pending;
  const online = info.status === 'active' || info.status === 'legacy';
  const pay = payTier === null ? null : info.plans.find(p => p.tier === payTier) || { tier: info.tier, price: info.price };
  const upgrading = pay && pay.tier > info.tier;
  // Mês já pago: cadastrar o cartão só liga a renovação, sem cobrar agora.
  const cardChargesNow = pay && (upgrading || info.status !== 'active' || info.graceUntil);

  return (
    <div className="space-y-6 max-w-xl">
      <h3 className="font-semibold text-lg border-b pb-2 flex items-center gap-2"><CreditCard className="w-5 h-5" /> Plano</h3>

      <div className="border rounded-xl p-5 space-y-3 bg-white">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <span className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-sm font-medium ${st.cls}`}>
            <st.icon className="w-4 h-4" /> {st.label}
          </span>
          {info.price && <span className="text-gray-700"><strong>{brl(info.price)}</strong>/mês</span>}
        </div>

        {info.cardFailed && (
          <p className="text-sm text-amber-800">
            {info.paused ? 'A renovação no cartão está pausada no Mercado Pago.' : 'Não conseguimos renovar no cartão.'} Seu perfil fica no ar até <strong>{fmtDate(info.onlineUntil)}</strong>. {info.canPayPix ? 'Pague com Pix ou cadastre outro cartão' : 'Cadastre o cartão de novo'} para não sair do ar.
          </p>
        )}
        {info.status === 'active' && !info.cardFailed && (
          <p className="text-sm text-gray-600">
            {info.canceled ? 'Renovação cancelada. ' : ''}Seu perfil está no ar até <strong>{fmtDate(info.activeUntil)}</strong>
            {info.hasSubscription ? ' e renova automaticamente no cartão.' : info.canceled ? '.' : '. Renove antes para não sair do ar.'}
          </p>
        )}
        {info.status === 'pending' && <p className="text-sm text-amber-800">Pague o primeiro mês para colocar seu perfil no ar.</p>}
        {info.status === 'expired' && <p className="text-sm text-red-700">Seu perfil está <strong>fora do ar</strong> desde {fmtDate(info.activeUntil)}. Pague o mês para voltar na hora.</p>}
        {info.status === 'canceled' && <p className="text-sm text-gray-700">Assinatura cancelada. Seu perfil está fora do ar. Pague um mês para voltar.</p>}
        {info.status === 'legacy' && <p className="text-sm text-gray-600">Sua conta é anterior às assinaturas e continua no ar.</p>}

        {info.canPay && !pay && (
          <button onClick={() => { setError(''); setMsg(''); setPayTier(info.tier); }}
            className={`w-full py-3 rounded-lg font-semibold ${online && !info.cardFailed ? 'border text-gray-800 hover:bg-gray-50' : 'bg-green-600 hover:bg-green-700 text-white'}`}>
            {info.status === 'legacy' ? 'Assinar agora' : info.cardFailed ? (info.canPayPix ? 'Pagar com Pix ou trocar o cartão' : 'Cadastrar o cartão de novo') : !online ? `Pagar ${brl(info.price)} e voltar ao ar` : info.canPayPix ? 'Renovar com Pix ou cartão' : 'Ativar renovação no cartão'}
          </button>
        )}

        {pay && (
          <div className="space-y-3 pt-3 border-t">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-gray-900">Até {pay.tier} produtos · {brl(pay.price)}/mês</p>
                {upgrading && <p className="text-sm text-gray-500">O novo limite vale assim que o pagamento for aprovado, e você ganha mais 1 mês.{info.hasSubscription ? ` A renovação passa para o cartão informado aqui, por ${brl(pay.price)}/mês.` : ''}</p>}
              </div>
              <button onClick={() => setPayTier(null)} className="text-sm text-gray-500 hover:underline">Fechar</button>
            </div>
            {info.hasSubscription && !info.publicKey ? (
              <p className="text-sm text-gray-600">O pagamento com cartão está indisponível no momento. Tente de novo mais tarde.</p>
            ) : !info.publicKey && !upgrading && !info.canPayPix ? (
              <p className="text-sm text-gray-600">Seu mês já está pago. A renovação por Pix abre 10 dias antes do vencimento.</p>
            ) : (
              <PaymentPanel
                key={pay.tier}
                amount={pay.price}
                publicKey={info.publicKey}
                allowPix={!info.hasSubscription && (upgrading || info.canPayPix)}
                cardNote={cardChargesNow ? undefined : `Nada é cobrado agora: seu mês já está pago. A primeira cobrança de ${brl(pay.price)} será em ${fmtDate(info.activeUntil)}.`}
                cardLabel={cardChargesNow ? undefined : 'Ativar renovação automática'}
                createPix={() => api.post('/billing/pix', { tier: pay.tier }).then(r => r.data)}
                checkPix={(p) => api.get(`/billing/pix/${p.paymentId}`).then(r => r.data)}
                payCard={async (card) => {
                  const { data } = await api.post('/billing/card', { tier: pay.tier, card });
                  await paid(data.status === 'done' ? pay.tier : info.tier, data.message);
                }}
                onPaid={() => paid(pay.tier)}
              />
            )}
          </div>
        )}

        {info.canCancel && (
          <button onClick={cancel} disabled={busy} className="block text-sm text-red-600 hover:underline disabled:opacity-60">
            Cancelar renovação automática
          </button>
        )}

        {msg && <p className="text-sm text-green-700">{msg}</p>}
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button onClick={() => { setLoading(true); load(); }} className="text-xs text-gray-500 inline-flex items-center gap-1 hover:underline">
          <RefreshCw className="w-3 h-3" /> Atualizar situação
        </button>
      </div>

      {info.plans?.length > 1 && (
        <div className="border rounded-xl p-5 space-y-3 bg-white">
          <div>
            <p className="font-semibold text-gray-900">Quantidade de produtos</p>
            <p className="text-sm text-gray-500">Você usa {info.productCount} de {info.tier} produtos. Escolha o plano que cabe no seu cardápio.</p>
            {info.pendingTier && (
              <p className="text-sm text-amber-800 mt-1">Plano de até {info.pendingTier} produtos assinado: o novo limite é liberado quando o primeiro pagamento for aprovado.</p>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {info.plans.map(opt => {
              const current = opt.tier === info.tier;
              const tooSmall = info.productCount > opt.tier;
              return (
                <div key={opt.tier} className={`rounded-xl border-2 p-4 flex flex-col gap-2 ${current ? 'border-blue-600 bg-blue-50' : 'border-gray-200'}`}>
                  <p className="font-semibold text-gray-900">Até {opt.tier} produtos</p>
                  <p className="text-lg font-bold text-gray-900">{brl(opt.price)}<span className="text-xs font-normal text-gray-500">/mês</span></p>
                  {current ? (
                    <span className="mt-auto text-sm font-medium text-blue-700">Seu plano</span>
                  ) : (
                    <button
                      onClick={() => changePlan(opt)} disabled={busy || tooSmall}
                      title={tooSmall ? `Você tem ${info.productCount} produtos: remova alguns antes` : ''}
                      className="mt-auto py-2 rounded-lg border text-sm font-medium hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {opt.tier > info.tier ? 'Aumentar' : 'Diminuir'}
                    </button>
                  )}
                  {tooSmall && !current && <p className="text-xs text-gray-500">Remova {info.productCount - opt.tier} produto(s) para usar este plano.</p>}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {info.shipping?.status && info.shipping.status !== 'none' && (
        <div className="border rounded-xl p-4 bg-white flex gap-3 items-start">
          <Truck className="w-5 h-5 text-gray-500 mt-0.5" />
          <div className="text-sm text-gray-700">
            <p className="font-medium">Tag NFC</p>
            <p>{SHIPPING[info.shipping.status]}{info.shipping.status === 'sent' && info.shipping.sentAt ? ` (${fmtDate(info.shipping.sentAt)})` : ''}</p>
            <p className="text-gray-500 mt-1">Enquanto isso, use seu link e o QR Code em Compartilhar. Você também pode gravar uma tag em branco pelo botão "Gravar tag".</p>
          </div>
        </div>
      )}
    </div>
  );
}
