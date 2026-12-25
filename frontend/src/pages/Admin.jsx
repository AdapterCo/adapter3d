import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Save, LogOut, Share2, Copy, ExternalLink, RefreshCw, Eye, X, Nfc } from 'lucide-react';
import QRCode from 'react-qr-code';
import api from '../services/api';
import PublicCard from './PublicCard';
import LoadError from '../components/LoadError';
import NfcWriter from '../components/admin/NfcWriter';

import BasicTab from '../components/admin/BasicTab';
import LinksTab from '../components/admin/LinksTab';
import ThemeTab from '../components/admin/ThemeTab';
import PetTab from '../components/admin/PetTab';
import OwnerTab from '../components/admin/OwnerTab';
import HealthTab from '../components/admin/HealthTab';
import LostTab from '../components/admin/LostTab';
import CategoriesTab from '../components/admin/CategoriesTab';
import ProductsTab from '../components/admin/ProductsTab';
import ContactTab from '../components/admin/ContactTab';
import ReviewTab from '../components/admin/ReviewTab';
import OrdersTab from '../components/admin/OrdersTab';
import StatsTab from '../components/admin/StatsTab';
import PlanTab from '../components/admin/PlanTab';
import HoursTab from '../components/admin/HoursTab';
import TablesTab from '../components/admin/TablesTab';
import CustomersTab from '../components/admin/CustomersTab';
import AccountTab from '../components/admin/AccountTab';
import ProfileChecklist from '../components/admin/ProfileChecklist';
import { askConfirm, copyText, toast, toastError } from '../services/feedback';

const TABS_BY_TYPE = {
  business: ['basic', 'stats', 'links', 'review', 'theme', 'account'],
  pet: ['basic', 'stats', 'pet', 'owner', 'health', 'lost', 'theme', 'account'],
  menu: ['basic', 'stats', 'customers', 'plan', 'categories', 'products', 'orders', 'tables', 'hours', 'contact', 'review', 'theme', 'account'],
  storefront: ['basic', 'stats', 'customers', 'plan', 'categories', 'products', 'orders', 'hours', 'contact', 'review', 'theme', 'account']
};

const TAB_LABEL = {
  basic: 'Informações',
  links: 'Redes & Contato',
  theme: 'Aparência',
  pet: 'Pet',
  owner: 'Tutor',
  health: 'Saúde',
  lost: '🆘 Modo Perdido',
  categories: 'Categorias',
  products: 'Produtos',
  contact: 'Contato',
  review: '📍 Google Maps',
  orders: '🛒 Pedidos',
  stats: '📊 Estatísticas',
  plan: '💳 Plano',
  hours: '🕒 Horários',
  tables: '🍽️ Mesas',
  customers: '👥 Clientes',
  account: '🔒 Senha e e-mail'
};

const TAB_COMPONENT = {
  basic: BasicTab,
  links: LinksTab,
  theme: ThemeTab,
  pet: PetTab,
  owner: OwnerTab,
  health: HealthTab,
  lost: LostTab,
  categories: CategoriesTab,
  products: ProductsTab,
  contact: ContactTab,
  review: ReviewTab,
  orders: OrdersTab,
  stats: StatsTab,
  plan: PlanTab,
  hours: HoursTab,
  tables: TablesTab,
  customers: CustomersTab,
  account: AccountTab
};

export default function Admin() {
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState('basic');
  const [showShareModal, setShowShareModal] = useState(false);
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [showNfc, setShowNfc] = useState(false);
  // Última versão salva (JSON) para saber se há alterações não salvas.
  const [savedJson, setSavedJson] = useState(null);

  useEffect(() => {
    const fetchUserData = async () => {
      try {
        const response = await api.get('/auth/me');
        setData(response.data);
        setSavedJson(JSON.stringify(response.data));
      } catch (error) {
        console.error('Error fetching data', error);
        // Sem internet ou servidor reiniciando: a sessão continua valendo.
        if (![401, 403, 404].includes(error.response?.status)) {
          setLoadError(true);
          return;
        }
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        navigate('/login');
      } finally {
        setLoading(false);
      }
    };

    if (!localStorage.getItem('token')) {
      navigate('/login');
    } else {
      fetchUserData();
    }
  }, [navigate, attempt]);

  const handleImageUpload = async (e, fieldName) => {
    const file = e.target.files[0];
    if (!file) return;

    const formData = new FormData();
    formData.append('image', file);

    try {
      const res = await api.post('/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      if (fieldName === 'avatar') {
        setData(prev => ({ ...prev, avatar: res.data.url }));
      } else if (fieldName === 'backgroundImage') {
        setData(prev => ({ ...prev, theme: { ...prev.theme, backgroundImage: res.data.url } }));
      }
    } catch (error) {
      console.error('Error uploading image:', error);
      toastError(error.response?.data?.message || 'Não foi possível enviar a imagem. Tente de novo.');
    }
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    const snapshot = JSON.stringify(data);
    try {
      // Pet: mantém `name` (usado pelo JWT/login) sincronizado com nome do pet.
      const payload = data.profileType === 'pet' && data.pet?.name
        ? { ...data, name: data.pet.name }
        : data;
      await api.put(`/users/${data.id}`, payload);
      setSavedJson(snapshot);
      toast('Alterações salvas.');

      const localUser = JSON.parse(localStorage.getItem('user') || '{}');
      localUser.slug = data.slug;
      localStorage.setItem('user', JSON.stringify(localUser));
    } catch (error) {
      console.error('Error saving data:', error);
      toastError(error.response?.data?.message || 'Não foi possível salvar. Confira a internet e tente de novo.');
    } finally {
      setSaving(false);
    }
  };

  const dirty = Boolean(data && savedJson !== null && JSON.stringify(data) !== savedJson);

  // Mudança que já foi gravada no servidor (ex.: troca de plano): aplica nos
  // dados e na versão salva, para não aparecer como "alteração não salva".
  const onServerUpdate = (patch) => {
    setData(prev => ({ ...prev, ...patch }));
    setSavedJson(prev => (prev ? JSON.stringify({ ...JSON.parse(prev), ...patch }) : prev));
  };

  // Fechar/recarregar a aba com alterações pendentes: o navegador pede confirmação.
  useEffect(() => {
    if (!dirty) return undefined;
    const onBeforeUnload = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  // Ctrl+S / Cmd+S salva, como em qualquer editor.
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (dirty) handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const handleLogout = async () => {
    if (dirty && !await askConfirm({ title: 'Sair sem salvar?', text: 'As alterações que você fez serão perdidas.', confirm: 'Sair sem salvar', danger: true })) return;
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    navigate('/login');
  };

  if (loading) return <div className="min-h-screen flex items-center justify-center">Carregando painel...</div>;
  if (loadError) return <LoadError text="Não foi possível abrir o painel." onRetry={() => { setLoadError(false); setLoading(true); setAttempt(n => n + 1); }} />;
  if (!data) return null;

  const tabs = TABS_BY_TYPE[data.profileType] || TABS_BY_TYPE.business;
  const ActiveTabComponent = TAB_COMPONENT[activeTab] || BasicTab;
  const publicUrl = `${window.location.origin}/${data.slug}`;
  // Endereço fixo da tag: é ele que vai no chip NFC e nos QRs impressos.
  // /tag/:id redireciona para o slug atual, então trocar o link do perfil
  // não quebra nada que já foi gravado ou impresso.
  const permanentUrl = `${window.location.origin}/tag/${encodeURIComponent(data.id)}`;

  return (
    <div className="min-h-screen bg-gray-100 flex flex-col">
      <div className="w-full bg-white min-h-screen shadow-xl z-10 flex flex-col">
        {/* Header */}
        <header className="px-4 sm:px-6 py-3 sm:py-4 border-b flex flex-wrap justify-between items-center gap-x-4 gap-y-2 sticky top-0 bg-white z-20">
          <div className="min-w-0">
            <h1 className="text-xl font-bold text-gray-800">Painel de Controle</h1>
            <a href={publicUrl} target="_blank" rel="noopener noreferrer" className="text-sm text-blue-600 hover:underline flex items-center mt-1 break-all">
              {window.location.host}/{data.slug} <ExternalLink className="w-3 h-3 ml-1 flex-shrink-0" />
            </a>
          </div>
          <div className="flex gap-1 sm:gap-2 w-full lg:w-auto">
            <button aria-label="Ver como ficou" onClick={() => setShowPreviewModal(true)} className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg flex items-center transition-colors">
              <Eye className="w-5 h-5 mr-1" /> <span className="hidden sm:inline">Prévia</span>
            </button>
            <button aria-label="Gravar tag NFC" onClick={() => setShowNfc(true)} className="p-2 text-gray-600 hover:bg-gray-100 rounded-lg flex items-center transition-colors" title="Gravar tag NFC">
              <Nfc className="w-5 h-5 mr-1" /> <span className="hidden sm:inline">Gravar tag</span>
            </button>
            <button aria-label="Compartilhar" onClick={() => setShowShareModal(true)} className="p-2 text-gray-600 hover:bg-gray-100 rounded-lg flex items-center transition-colors">
              <Share2 className="w-5 h-5 mr-1" /> <span className="hidden sm:inline">Compartilhar</span>
            </button>
            <button aria-label="Sair do painel" onClick={handleLogout} className="p-2 text-red-500 hover:bg-red-50 rounded-lg flex items-center transition-colors">
              <LogOut className="w-5 h-5" />
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className={`relative ml-auto px-4 py-2 text-white rounded-lg flex items-center font-medium transition-colors disabled:opacity-70 ${dirty ? 'bg-amber-600 hover:bg-amber-700' : 'bg-blue-600 hover:bg-blue-700'}`}
              title={dirty ? 'Há alterações não salvas (Ctrl+S)' : 'Tudo salvo'}
            >
              {saving ? <RefreshCw className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
              Salvar
              {dirty && !saving && <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-red-500 border-2 border-white" aria-hidden="true" />}
            </button>
          </div>
        </header>

        {/* Aviso de assinatura (cardápio/vitrine): perfil fora do ar */}
        {data.subscriptionState?.required && !data.subscriptionState.active && (
          <div className={`mx-6 mt-4 rounded-lg border p-3 text-sm flex flex-wrap items-center justify-between gap-2 ${data.subscriptionState.status === 'pending' ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-red-50 border-red-200 text-red-800'}`}>
            <span>
              {data.subscriptionState.status === 'pending'
                ? 'Seu perfil está fora do ar: falta pagar o primeiro mês.'
                : 'Seu perfil está fora do ar: a assinatura não está paga.'}
            </span>
            <button onClick={() => setActiveTab('plan')} className="px-3 py-1.5 rounded-md bg-white border font-medium hover:bg-gray-50">
              Ver plano e pagar
            </button>
          </div>
        )}

        {/* Cobrança no cartão falhou: ainda no ar, mas precisa resolver */}
        {data.subscriptionState?.active && data.subscriptionState.cardFailed && (
          <div className="mx-6 mt-4 rounded-lg border p-3 text-sm flex flex-wrap items-center justify-between gap-2 bg-amber-50 border-amber-200 text-amber-900">
            <span>{data.subscriptionState.paused ? 'A renovação do seu plano no cartão está pausada.' : 'Não conseguimos renovar seu plano no cartão.'} Resolva para o perfil não sair do ar.</span>
            <button onClick={() => setActiveTab('plan')} className="px-3 py-1.5 rounded-md bg-white border font-medium hover:bg-gray-50">
              Ver plano e pagar
            </button>
          </div>
        )}

        {dirty && (
          <div className="lg:sticky lg:top-[85px] z-10 mx-6 mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 flex flex-wrap items-center justify-between gap-2" role="status">
            <span>Você tem alterações não salvas.</span>
            <button onClick={handleSave} disabled={saving} className="px-3 py-1 rounded-md bg-amber-600 text-white font-medium hover:bg-amber-700 disabled:opacity-70">Salvar agora</button>
          </div>
        )}

        <ProfileChecklist data={data} onGo={setActiveTab} />

        {/* Tabs */}
        <div className="flex border-b px-6 pt-4 space-x-6 overflow-x-auto">
          {tabs.map(tab => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)} aria-current={activeTab === tab ? 'page' : undefined}
              className={`pb-3 font-medium text-sm whitespace-nowrap transition-all border-b-2 ${activeTab === tab ? (tab === 'lost' ? 'border-red-600 text-red-600' : 'border-blue-600 text-blue-600') : 'border-transparent text-gray-500 hover:text-gray-700'}`}
            >
              {TAB_LABEL[tab]}
            </button>
          ))}
        </div>

        {/* Form Content */}
        <div className="p-6 flex-grow">
          <ActiveTabComponent
            data={data}
            setData={setData}
            onImageUpload={handleImageUpload}
            onServerUpdate={onServerUpdate}
          />
        </div>
      </div>

      {/* Preview Modal */}
      {showPreviewModal && (
        <div role="dialog" aria-modal="true" aria-label="Prévia do perfil" className="fixed inset-0 bg-gray-900 z-50 flex flex-col">
          <div className="flex justify-between items-center px-4 py-3 bg-gray-800 text-white shadow-lg">
            <div className="flex items-center gap-2">
              <Eye className="w-5 h-5" />
              <span className="font-medium">Prévia do perfil</span>
            </div>
            <button
              onClick={() => setShowPreviewModal(false)} aria-label="Voltar a editar"
              className="p-2 hover:bg-gray-700 rounded-lg transition-colors flex items-center gap-1"
            >
              <X className="w-5 h-5" />
              <span className="hidden sm:inline text-sm">Voltar a editar</span>
            </button>
          </div>

          <div className="flex-1 overflow-hidden flex justify-center items-center md:p-8">
            <div className="w-full h-full md:w-[320px] md:h-[650px] md:bg-black md:rounded-[40px] md:border-[8px] md:border-black md:shadow-2xl overflow-hidden relative bg-white">
              <div className="hidden md:block absolute top-0 inset-x-0 h-6 bg-black z-20 rounded-b-xl w-32 mx-auto"></div>
              <div className="w-full h-full overflow-y-auto no-scrollbar bg-white">
                <PublicCard previewData={data} />
              </div>
            </div>
          </div>
        </div>
      )}

      {showNfc && <NfcWriter url={permanentUrl} onClose={() => setShowNfc(false)} />}

      {/* Share Modal */}
      {showShareModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex justify-center items-center z-50 p-4">
          <div role="dialog" aria-modal="true" aria-label="Compartilhar" className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-2xl">
            <h3 className="text-lg font-bold mb-4 flex justify-between items-center">
              Compartilhar Cartão
              <button aria-label="Fechar" onClick={() => setShowShareModal(false)} className="p-1 text-gray-500 hover:text-gray-700"><X className="w-5 h-5" /></button>
            </h3>
            <div className="flex justify-center mb-2 p-4 bg-gray-50 rounded-xl border">
              <QRCode value={permanentUrl} size={180} />
            </div>
            <p className="text-xs text-gray-500 text-center mb-5">
              QR permanente: pode imprimir em placas e cartões. Continua funcionando mesmo se você mudar o link do perfil.
            </p>
            <div className="space-y-3">
              <a href={publicUrl} target="_blank" rel="noopener noreferrer" className="w-full flex items-center justify-center p-3 border rounded-lg hover:bg-gray-50 transition-colors font-medium text-gray-700">
                <ExternalLink className="w-4 h-4 mr-2" /> Abrir Link
              </a>
              <button
                onClick={() => copyText(publicUrl)}
                className="w-full flex items-center justify-center p-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors font-medium"
              >
                <Copy className="w-4 h-4 mr-2" /> Copiar link para compartilhar
              </button>
              <button
                onClick={() => { setShowShareModal(false); setShowNfc(true); }}
                className="w-full flex items-center justify-center p-3 border rounded-lg hover:bg-gray-50 transition-colors font-medium text-gray-700"
              >
                <Nfc className="w-4 h-4 mr-2" /> Gravar tag NFC
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
