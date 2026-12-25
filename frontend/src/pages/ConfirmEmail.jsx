import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import api from '../services/api';

// Link enviado ao novo e-mail. Confirma no clique, e não ao abrir: leitores de
// e-mail abrem links sozinhos para checar segurança.
export default function ConfirmEmail() {
  const token = useSearchParams()[0].get('token') || '';
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState('');
  const [error, setError] = useState(token ? '' : 'Este link está incompleto. Peça a troca de novo no painel.');

  const confirm = async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.post('/auth/confirm-email', { token });
      setDone(data.message);
    } catch (err) {
      setError(err.response?.data?.message || 'Não foi possível confirmar. Tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-8 text-center space-y-4">
        <img src="/logo.svg" alt="Adapter Cards" className="h-16 w-auto mx-auto" />
        <h1 className="text-xl font-bold text-gray-900">Confirmar novo e-mail</h1>
        {done ? (
          <>
            <CheckCircle2 className="w-12 h-12 mx-auto text-green-600" />
            <p className="text-gray-700" role="status">{done}</p>
          </>
        ) : token && (
          <button type="button" onClick={confirm} disabled={loading}
            className="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold disabled:opacity-70">
            {loading ? 'Confirmando...' : 'Usar este e-mail na minha conta'}
          </button>
        )}
        {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
        <Link to="/admin" className="inline-block text-sm text-blue-600 hover:underline">Ir para o painel</Link>
      </div>
    </div>
  );
}
