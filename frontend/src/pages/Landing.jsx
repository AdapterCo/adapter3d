import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import { COMPANY } from '../legal/company';
import chameleon from '../assets/landing/chameleon.svg';
import menuShot from '../assets/landing/menu.webp';
import storeShot from '../assets/landing/store.webp';
import cardShot from '../assets/landing/card.webp';
import petShot from '../assets/landing/pet.webp';
import modalShot from '../assets/landing/modal.webp';
import doneShot from '../assets/landing/done.webp';
import customersShot from '../assets/landing/customers.webp';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow-condensed/latin-700-italic.css';
import './landing.css';

// O azul é o da logo; as outras cores vêm das telas de cada produto, que são do
// sistema real, com lojas e pessoas fictícias.
const PRODUCTS = {
  menu: {
    tab: 'Cardápio',
    title: 'O cliente encosta o celular na mesa e o pedido chega no seu WhatsApp',
    text: 'Um cardápio digital com carrinho, adicionais, entrega por bairro e Pix já com o valor do pedido.',
    shot: menuShot,
    subscribe: '/assinar?tipo=cardapio', action: 'Assinar o cardápio'
  },
  storefront: {
    tab: 'Vitrine',
    title: 'Sua loja inteira em um link, com carrinho e pedido no WhatsApp',
    text: 'Fotos, tamanhos, cores e promoções. Cada produto tem um link próprio para você mandar ao cliente.',
    shot: storeShot,
    subscribe: '/assinar?tipo=vitrine', action: 'Assinar a vitrine'
  },
  card: {
    tab: 'Cartão de visita',
    title: 'Encoste o cartão no celular e a pessoa já fica com o seu contato',
    text: 'WhatsApp, telefone, redes sociais, Pix e avaliação no Google em uma página só. Mudou de número? Você troca pelo painel e o cartão continua o mesmo.',
    shot: cardShot, alt: 'Cartão de visita digital de uma arquiteta de exemplo, com botões de contato e redes sociais'
  },
  pet: {
    tab: 'Etiqueta pet',
    title: 'Quem encontrar seu pet encosta na etiqueta e fala com você',
    text: 'Contato do tutor, alergias e remédios na coleira. Se ele sumir, ative o modo perdido e a página vira um alerta com recompensa.',
    shot: petShot, alt: 'Página do cachorro de exemplo Thor, com botões para falar com o tutor'
  }
};

const STEPS = [
  { title: 'O cliente abre o cardápio', text: 'Ele encosta o celular na tag ou aponta a câmera para o QR Code. Não instala nada.', shot: menuShot },
  { title: 'Monta o pedido sozinho', text: 'Escolhe tamanho e adicionais e vê o total na hora, com taxa de entrega e cupom.', shot: modalShot },
  { title: 'Envia para o seu WhatsApp', text: 'O pedido chega escrito, item por item. No Pix, o QR Code já sai com o valor certo.', shot: doneShot }
];

const FEATURES = [
  ['Cartão fidelidade', 'O cliente junta um selo por pedido. O selo só entra quando você confirma que recebeu.'],
  ['Lista de clientes', 'Nome e WhatsApp de quem aceitou receber novidades, pronta para baixar.'],
  ['Cupons', 'Desconto em porcentagem ou em reais, com pedido mínimo se você quiser.'],
  ['Pedido na mesa', 'Cada mesa tem seu QR Code. O pedido já chega com o número dela.'],
  ['Entrega por bairro', 'Uma taxa para cada bairro e frete grátis a partir do valor que você definir.'],
  ['Horário de funcionamento', 'A página mostra se a loja está aberta e a que horas fecha.'],
  ['Avaliação no Google', 'Um botão leva o cliente direto para a tela de avaliar a sua loja.'],
  ['Estatísticas', 'Visitas, leituras da tag e produtos mais vistos, com resumo mensal por e-mail.']
];

const QUESTIONS = [
  ['Meu cliente precisa instalar algum aplicativo?', 'Não. A página abre no navegador do celular, pela tag NFC, pelo QR Code ou pelo link.'],
  ['E se o celular do cliente não tiver NFC?', 'Ele aponta a câmera para o QR Code e abre a mesma página.'],
  ['Preciso esperar a tag chegar para começar?', 'Não. O link e o QR Code funcionam assim que o pagamento é aprovado. A tag vai pelo correio para o endereço do cadastro.'],
  ['Como eu pago?', 'Com Pix ou cartão de crédito, sem sair do site. No cartão a renovação é automática. No Pix, você recebe um aviso por e-mail antes de vencer e paga pelo painel.'],
  ['Posso cancelar?', 'Pode, a qualquer momento, na aba Plano do painel. A página fica no ar até o fim do período pago.'],
  ['O dinheiro das vendas passa por vocês?', 'Não. O pedido chega no seu WhatsApp e o Pix cai direto na sua conta. Não cobramos comissão por pedido.']
];

const brl = (n) => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const buyMail = (what) => `mailto:${COMPANY.email}?subject=${encodeURIComponent(`Quero comprar: ${what}`)}`;

export default function Landing() {
  const [kind, setKind] = useState('menu');
  const [planKind, setPlanKind] = useState('menu');
  const [prices, setPrices] = useState(null);
  const logged = Boolean(localStorage.getItem('token'));
  const product = PRODUCTS[kind];

  useEffect(() => {
    api.get('/billing/prices').then(r => setPrices(r.data)).catch(() => setPrices({}));
  }, []);

  const plansOf = (k) => (Array.isArray(prices?.plans?.[k]) ? prices.plans[k] : []);
  const cheapest = plansOf(kind).length ? Math.min(...plansOf(kind).map(p => p.price)) : null;

  const pick = (k) => {
    setKind(k);
    if (PRODUCTS[k].subscribe) setPlanKind(k);
  };

  return (
    <div className="lp">
      <header className="lp-bar"><div className="lp-wrap">
        <Link to="/" aria-label="Adapter Cards, página inicial"><img src="/logo.svg" alt="" width="2246" height="848" /></Link>
        <nav aria-label="Principal">
          <a href="#planos">Planos</a>
          <Link to={logged ? '/admin' : '/login'}>{logged ? 'Meu painel' : 'Entrar'}</Link>
        </nav>
      </div></header>

      <main>
        <section className="lp-hero">
          <div className="lp-wrap lp-copy">
            <h1 aria-live="polite">{product.title}</h1>
            <div>
              <p className="lp-lead">{product.text}</p>
              {product.subscribe ? (
                <>
                  <Link className="lp-buy" to={product.subscribe}>{product.action}</Link>
                  <p className="lp-note">{cheapest !== null && `A partir de ${brl(cheapest)} por mês. `}Sem comissão por pedido.</p>
                </>
              ) : (
                <>
                  <a className="lp-buy" href={buyMail(product.tab)}>Pedir por e-mail</a>
                  <p className="lp-note">Sem mensalidade. Já tem a tag? <Link to="/login" state={{ tab: 'tag' }}>Ative aqui</Link>.</p>
                </>
              )}
            </div>
          </div>
          <div className="lp-wrap lp-shelf" role="group" aria-label="Escolha o produto">
            {Object.entries(PRODUCTS).map(([k, p]) => (
              <button key={k} type="button" aria-pressed={k === kind} onClick={() => pick(k)}>
                <span className="lp-name">{p.tab}</span>
                <span className="lp-phone">
                  <span className="lp-chameleon" style={{ maskImage: `url("${chameleon}")`, WebkitMaskImage: `url("${chameleon}")` }} />
                  <span className="lp-screen"><img src={p.shot} alt="" width="640" height="1385" /></span>
                </span>
              </button>
            ))}
          </div>
        </section>

        <section className="lp-wrap lp-section">
          <h2>Como o pedido chega até você</h2>
          <ol className="lp-steps">
            {STEPS.map(step => (
              <li key={step.title}>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
                <div><img src={step.shot} alt="" width="640" height="1385" loading="lazy" /></div>
              </li>
            ))}
          </ol>
        </section>

        <section className="lp-ink">
          <div className="lp-wrap lp-section lp-return">
            <h2>O que ajuda esse cliente a voltar</h2>
            <img src={customersShot} alt="Tela de clientes do painel, com um pedido aguardando confirmação e os selos de cada cliente" width="1100" height="1296" loading="lazy" />
            <dl>
              {FEATURES.map(([name, text]) => (
                <div key={name}><dt>{name}</dt><dd>{text}</dd></div>
              ))}
            </dl>
          </div>
        </section>

        <section className="lp-wrap lp-section lp-split" id="planos">
          <div>
            <h2>Escolha pela quantidade de produtos</h2>
            <p className="lp-lead">Todos os planos têm os mesmos recursos. Dá para mudar depois, pelo painel.</p>
          </div>
          <div>
          <div className="lp-switch" role="group" aria-label="Planos para">
            {['menu', 'storefront'].map(k => (
              <button key={k} type="button" aria-pressed={k === planKind} onClick={() => setPlanKind(k)}>{PRODUCTS[k].tab}</button>
            ))}
          </div>
          {plansOf(planKind).length > 0 ? (
            <ul className="lp-plans">
              {plansOf(planKind).map(p => (
                <li key={p.tier}>
                  <span>Até {p.tier} produtos</span>
                  <strong>{brl(p.price)}<small> por mês</small></strong>
                  <Link className="lp-buy" to={`${PRODUCTS[planKind].subscribe}&plano=${p.tier}`} aria-label={`Assinar ${PRODUCTS[planKind].tab.toLowerCase()} até ${p.tier} produtos`}>Assinar</Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="lp-plans-empty">{prices ? <>Não foi possível mostrar os preços agora. <Link to={PRODUCTS[planKind].subscribe}>Veja na página de assinatura</Link>.</> : 'Carregando os preços...'}</p>
          )}
          </div>
        </section>

        <section className="lp-ice">
          <div className="lp-wrap lp-section">
            <h2>Sem mensalidade</h2>
            <div className="lp-pair">
              {['card', 'pet'].map(k => (
                <article key={k}>
                  <div>
                    <h3>{PRODUCTS[k].tab}</h3>
                    <p>{PRODUCTS[k].text}</p>
                    <a href={buyMail(PRODUCTS[k].tab)}>Pedir por e-mail</a>
                  </div>
                  <img src={PRODUCTS[k].shot} alt={PRODUCTS[k].alt} width="640" height="1385" loading="lazy" />
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="lp-wrap lp-section lp-split lp-faq">
          <h2>Perguntas de quem vai assinar</h2>
          <div>
            {QUESTIONS.map(([q, a]) => (
              <details key={q}><summary>{q}</summary><p>{a}</p></details>
            ))}
          </div>
        </section>
      </main>

      <footer className="lp-foot">
        <div className="lp-wrap">
          <span className="lp-foot-logo" role="img" aria-label="Adapter Co." />
          <nav aria-label="Rodapé">
            <a href={`mailto:${COMPANY.email}`}>{COMPANY.email}</a>
            <Link to="/login" state={{ tab: 'tag' }}>Ativar uma tag</Link>
            <Link to="/termos">Termos de Uso</Link>
            <Link to="/privacidade">Privacidade</Link>
          </nav>
          <p>{COMPANY.brand}, {COMPANY.city}</p>
        </div>
      </footer>
    </div>
  );
}
