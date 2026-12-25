// Título, descrição e indexação de cada página para o Google, que executa o
// JavaScript. As prévias do WhatsApp usam outro caminho (ogController).
const HOME = {
  title: 'Cardápio digital, vitrine e cartão com NFC e QR Code | Adapter Cards',
  description: 'Seu cliente encosta o celular, vê o cardápio ou a vitrine e o pedido chega no seu WhatsApp. Com Pix, cartão fidelidade e sem comissão por pedido.'
};

const PAGES = {
  '/': HOME,
  '/assinar': {
    title: 'Assinar cardápio digital ou vitrine | Adapter Cards',
    description: 'Escolha o plano de até 30, 50 ou 100 produtos e pague com Pix ou cartão. O link funciona assim que o pagamento é aprovado.'
  },
  '/termos': { title: 'Termos de Uso | Adapter Cards', description: 'Regras de uso, assinatura, renovação e cancelamento do Adapter Cards.' },
  '/privacidade': { title: 'Política de Privacidade | Adapter Cards', description: 'Quais dados o Adapter Cards guarda, para que usa e como pedir a exclusão.' }
};

function tag(selector, create) {
  let el = document.head.querySelector(selector);
  if (!el) { el = create(); document.head.appendChild(el); }
  return el;
}
const meta = (name) => tag(`meta[name="${name}"]`, () => Object.assign(document.createElement('meta'), { name }));

export function setPageMeta({ title, description, path, index = true }) {
  document.title = title;
  meta('description').content = description || HOME.description;
  meta('robots').content = index ? 'index, follow' : 'noindex';
  tag('link[rel="canonical"]', () => Object.assign(document.createElement('link'), { rel: 'canonical' })).href = `${window.location.origin}${path}`;
}

// Páginas do site. Painel, login, cadastro e links com token não vão ao Google.
export function setRouteMeta(pathname) {
  const path = pathname.replace(/\/+$/, '') || '/';
  const page = PAGES[path];
  setPageMeta(page ? { ...page, path } : { title: 'Adapter Cards', path, index: false });
}

const PROFILE_TEXT = {
  menu: (name) => `Veja o cardápio de ${name} e faça seu pedido pelo WhatsApp.`,
  storefront: (name) => `Veja os produtos de ${name} e compre pelo WhatsApp.`,
  business: (name) => `Contatos, redes sociais e links de ${name}.`
};

// Perfil de pet fica fora do Google: tem o telefone e o endereço do tutor.
export function setProfileMeta(data) {
  const name = data.name || 'Adapter Cards';
  const where = data.address ? ` ${data.address}` : '';
  setPageMeta({
    title: `${name} | Adapter Cards`,
    description: `${(PROFILE_TEXT[data.profileType] || PROFILE_TEXT.business)(name)}${where}`,
    path: `/${data.slug}`,
    index: data.profileType !== 'pet'
  });
}
