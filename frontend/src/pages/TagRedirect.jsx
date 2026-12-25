import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../services/api';
import LoadError from '../components/LoadError';

export default function TagRedirect() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [error, setError] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const checkTag = async () => {
      try {
        // We'll create a new endpoint or use an existing one to find slug by tag ID
        const response = await api.get(`/users/tag/${id}`);
        if (response.data && response.data.slug) {
          // fromTag: a visita conta como leitura da tag (NFC/QR) nas estatísticas.
          // ?mesa=N (tag/QR de mesa) segue junto para o cardápio.
          navigate(`/${response.data.slug}${window.location.search}`, { replace: true, state: { fromTag: true } });
        } else {
          setError(true);
        }
      } catch (err) {
        if (err.response?.status !== 404) return setFailed(true);
        // Tag ainda não ativada: abre o cadastro dela na tela de entrada.
        navigate('/login', { replace: true, state: { tagId: id } });
      }
    };
    checkTag();
  }, [id, navigate, attempt]);

  if (failed) return <LoadError text="Não foi possível abrir esta tag." onRetry={() => { setFailed(false); setAttempt(n => n + 1); }} />;

  if (error) {
    return <div className="min-h-screen flex items-center justify-center text-red-500">Erro: Tag não encontrada.</div>;
  }

  return (
    <div className="min-h-screen flex items-center justify-center">
      Redirecionando...
    </div>
  );
}
