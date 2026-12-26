// Traduz os erros de "Salvar" do painel em mensagens que o lojista entende.

const blank = (v) => !String(v ?? '').trim();

// Itens sem nome, com a posição na lista. Retorna a mensagem ou null.
function missingNames(updates) {
  const at = (list) => (Array.isArray(list) ? list.findIndex(i => blank(i?.name)) : -1);
  const category = at(updates.categories);
  if (category >= 0) return `A ${category + 1}ª categoria está sem nome. Preencha o nome ou remova a categoria e salve de novo.`;
  const product = at(updates.products);
  if (product >= 0) return `O ${product + 1}º produto está sem nome. Preencha o nome ou remova o produto e salve de novo.`;
  return null;
}

const LABELS = [
  [/^products.*\.description/, 'descrição do produto'],
  [/^products.*specs/, 'ficha técnica do produto'],
  [/^products.*video/, 'vídeo do produto'],
  [/^products.*optionGroups/, 'variações e adicionais do produto'],
  [/^products.*\.name/, 'nome do produto'],
  [/^products.*[pP]rice/, 'preço do produto'],
  [/^products/, 'produtos'],
  [/^categories/, 'nome da categoria'],
  [/^orderSettings\.coupons/, 'cupons'],
  [/^orderSettings\.deliveryZones/, 'bairros de entrega'],
  [/^orderSettings\.loyalty/, 'cartão fidelidade'],
  [/^orderSettings/, 'configurações de pedidos'],
  [/^businessHours/, 'horários'],
  [/^pet\.weight/, 'peso do pet'],
  [/^pet\.birthDate/, 'data de nascimento do pet'],
  [/^pet\.allergies/, 'alergias'],
  [/^pet\.medications/, 'medicações'],
  [/^pet\.conditions/, 'condições de saúde'],
  [/^pet/, 'dados do pet'],
  [/^theme/, 'aparência'],
  [/^address/, 'endereço'],
  [/^customLinks/, 'links personalizados'],
  [/^(instagram|facebook|tiktok|youtube|linkedin)$/, 'redes sociais'],
  [/^whatsapp$/, 'WhatsApp'],
  [/^phone$/, 'telefone'],
  [/^pix$/, 'chave Pix'],
  [/^name$/, 'nome']
];
const labelOf = (path) => (LABELS.find(([re]) => re.test(path)) || [])[1] || 'um dos campos';

// Erro do Mongoose causado pelo que foi digitado -> mensagem; outro erro -> null.
function messageFor(err) {
  if (err?.code === 11000) return 'Este link já está em uso por outro usuário.';
  if (err?.name === 'CastError') return `Valor inválido em: ${labelOf(String(err.path || ''))}. Corrija e salve de novo.`;
  if (err?.name !== 'ValidationError') return null;
  const [path, first] = Object.entries(err.errors || {})[0] || ['', null];
  const label = labelOf(path);
  if (first?.kind === 'maxlength') return `Texto longo demais em: ${label} (máximo de ${first.properties?.maxlength} caracteres).`;
  if (first?.kind === 'user defined' && first.message) return first.message;
  return `Valor inválido em: ${label}. Corrija e salve de novo.`;
}

module.exports = { missingNames, messageFor };
