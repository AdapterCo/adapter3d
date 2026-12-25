import { useState } from 'react';
import api from '../../services/api';

const MIN_LENGTH = 8;
const input = 'w-full px-4 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 outline-none';
const label = 'block text-sm font-medium text-gray-700 mb-1';
const button = 'px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium disabled:opacity-70';

function Result({ value }) {
  if (!value) return null;
  return <p role={value.ok ? 'status' : 'alert'} className={`text-sm ${value.ok ? 'text-green-700' : 'text-red-600'}`}>{value.text}</p>;
}

function PasswordForm() {
  const [f, setF] = useState({ current: '', next: '', repeat: '' });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const set = (k) => (e) => setF(prev => ({ ...prev, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    if (f.next !== f.repeat) return setResult({ text: 'As senhas novas não conferem.' });
    setBusy(true);
    setResult(null);
    try {
      const { data } = await api.post('/auth/change-password', { currentPassword: f.current, password: f.next });
      localStorage.setItem('token', data.token); // o login anterior deixou de valer
      setF({ current: '', next: '', repeat: '' });
      setResult({ ok: true, text: data.message });
    } catch (err) {
      setResult({ text: err.response?.data?.message || 'Não foi possível trocar a senha. Tente novamente.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <h3 className="font-semibold text-lg border-b pb-2">Trocar senha</h3>
      <div>
        <label htmlFor="acc-current" className={label}>Senha atual</label>
        <input id="acc-current" type="password" autoComplete="current-password" required value={f.current} onChange={set('current')} className={input} />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label htmlFor="acc-next" className={label}>Nova senha (mín. {MIN_LENGTH} caracteres)</label>
          <input id="acc-next" type="password" autoComplete="new-password" required minLength={MIN_LENGTH} value={f.next} onChange={set('next')} className={input} />
        </div>
        <div>
          <label htmlFor="acc-repeat" className={label}>Repita a nova senha</label>
          <input id="acc-repeat" type="password" autoComplete="new-password" required minLength={MIN_LENGTH} value={f.repeat} onChange={set('repeat')} className={input} />
        </div>
      </div>
      <Result value={result} />
      <button disabled={busy} className={button}>{busy ? 'Salvando...' : 'Trocar senha'}</button>
    </form>
  );
}

function EmailForm({ data, onServerUpdate }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setResult(null);
    try {
      const res = await api.post('/auth/change-email', { email, password });
      onServerUpdate({ pendingEmail: res.data.pendingEmail });
      setEmail('');
      setPassword('');
      setResult({ ok: true, text: res.data.message });
    } catch (err) {
      setResult({ text: err.response?.data?.message || 'Não foi possível pedir a troca. Tente novamente.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <h3 className="font-semibold text-lg border-b pb-2">E-mail de acesso</h3>
      <p className="text-sm text-gray-700 break-all">E-mail atual: <strong>{data.email}</strong></p>
      {data.pendingEmail && !result?.ok && (
        <p className="text-sm text-amber-800 break-all">Aguardando confirmação em {data.pendingEmail}. O link vale por 1 hora; se venceu, peça de novo.</p>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label htmlFor="acc-email" className={label}>Novo e-mail</label>
          <input id="acc-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={input} />
        </div>
        <div>
          <label htmlFor="acc-email-pass" className={label}>Sua senha</label>
          <input id="acc-email-pass" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className={input} />
        </div>
      </div>
      <Result value={result} />
      <button disabled={busy} className={button}>{busy ? 'Enviando...' : 'Enviar link de confirmação'}</button>
    </form>
  );
}

export default function AccountTab({ data, onServerUpdate }) {
  return (
    <div className="space-y-10 max-w-2xl">
      <EmailForm data={data} onServerUpdate={onServerUpdate} />
      <PasswordForm />
    </div>
  );
}
