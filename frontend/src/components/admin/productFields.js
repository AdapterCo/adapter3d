// Sugestões de detalhes por tipo de produto: [campo, exemplo]. São só atalhos do
// painel: o lojista pode criar qualquer campo, e os que ele usa viram sugestão.
export const PRODUCT_TYPES = [
  { id: 'comida', name: 'Comida e bebida', fields: [['Ingredientes', 'queijo, tomate e manjericão'], ['Serve', '2 pessoas'], ['Peso', '350 g'], ['Volume', '500 ml'], ['Contém', 'glúten e leite'], ['Tempo de preparo', '30 minutos']] },
  { id: 'doces', name: 'Bolos e doces', fields: [['Sabor', 'chocolate com morango'], ['Rende', '20 fatias'], ['Peso', '2 kg'], ['Encomenda', 'com 2 dias de antecedência'], ['Conservação', 'na geladeira, até 3 dias'], ['Contém', 'ovos e leite']] },
  { id: 'roupa', name: 'Roupas', fields: [['Tamanhos', 'P, M, G e GG'], ['Tecido', 'algodão'], ['Cores', 'preto, branco e azul'], ['Modelagem', 'solta'], ['Medidas', 'busto 90 cm, comprimento 60 cm'], ['Lavagem', 'à mão']] },
  { id: 'calcado', name: 'Calçados e bolsas', fields: [['Numeração', '34 a 39'], ['Material', 'couro'], ['Cores', 'preto e caramelo'], ['Salto', '5 cm'], ['Medidas', '30 x 25 x 12 cm']] },
  { id: 'joia', name: 'Joias e acessórios', fields: [['Material', 'prata 925'], ['Banho', 'ouro 18k'], ['Pedra', 'zircônia'], ['Tamanho', 'aro 16'], ['Garantia', '6 meses']] },
  { id: 'beleza', name: 'Beleza e perfumaria', fields: [['Volume', '100 ml'], ['Indicado para', 'pele oleosa'], ['Fragrância', 'floral'], ['Modo de uso', 'aplicar à noite'], ['Validade', '12/2027']] },
  { id: 'eletronico', name: 'Celulares e eletrônicos', fields: [['Marca', 'nome da marca'], ['Memória', '128 GB'], ['Tela', '6,5 polegadas'], ['Voltagem', 'bivolt'], ['Estado', 'novo, na caixa'], ['Garantia', '1 ano']] },
  { id: 'casa', name: 'Móveis e decoração', fields: [['Medidas', '180 x 90 x 75 cm'], ['Material', 'madeira maciça'], ['Cor', 'natural'], ['Peso suportado', '120 kg'], ['Montagem', 'inclusa'], ['Prazo de entrega', '15 dias']] },
  { id: 'veiculo', name: 'Carros, motos e bicicletas', fields: [['Ano', '2024'], ['Quilometragem', '15.000 km'], ['Combustível', 'flex'], ['Câmbio', 'automático'], ['Autonomia', '60 km'], ['Cor', 'preta'], ['Garantia', '1 ano']] },
  { id: 'imovel', name: 'Imóveis', fields: [['Área', '65 m²'], ['Quartos', '2'], ['Banheiros', '1'], ['Vagas', '1'], ['Bairro', 'Centro'], ['Condomínio', 'R$ 350 por mês']] },
  { id: 'pet', name: 'Produtos para pets', fields: [['Indicado para', 'cães de porte médio'], ['Idade', 'a partir de 1 ano'], ['Sabor', 'frango'], ['Peso', '10 kg'], ['Tamanho', 'M']] },
  { id: 'infantil', name: 'Brinquedos e infantil', fields: [['Idade indicada', 'a partir de 3 anos'], ['Tamanho', '2 anos'], ['Material', 'madeira'], ['Pilhas', '2 AA, não inclusas'], ['Medidas', '30 x 20 cm']] },
  { id: 'artesanato', name: 'Artesanato e personalizados', fields: [['Material', 'cerâmica'], ['Medidas', '15 x 10 cm'], ['Personalização', 'nome e data'], ['Prazo de produção', '5 dias úteis'], ['Pedido mínimo', '10 unidades']] },
  { id: 'servico', name: 'Serviços', fields: [['Duração', '1 hora'], ['Inclui', 'material e mão de obra'], ['Atendimento', 'na loja ou em domicílio'], ['Agendamento', 'pelo WhatsApp'], ['Garantia', '90 dias']] }
];

const key = (s) => String(s || '').trim().toLowerCase();

// Exemplo do tipo escolhido; sem tipo, o de qualquer um que tenha o campo.
export function exampleFor(name, type) {
  const find = (t) => t?.fields.find(([n]) => key(n) === key(name))?.[1];
  return find(type) || find(PRODUCT_TYPES.find(find)) || '';
}

// Campos que a loja já usa nos outros produtos, dos mais usados para os menos.
export function storeFields(products, currentId) {
  const count = new Map();
  for (const p of products || []) {
    if (p._id === currentId) continue;
    for (const s of p.specs || []) {
      const k = key(s.name);
      if (k) count.set(k, { name: count.get(k)?.name || s.name.trim(), n: (count.get(k)?.n || 0) + 1 });
    }
  }
  return [...count.values()].sort((a, b) => b.n - a.n).map(c => c.name).slice(0, 12);
}

export const missingFields = (names, specs) =>
  names.filter(n => !(specs || []).some(s => key(s.name) === key(n)));
