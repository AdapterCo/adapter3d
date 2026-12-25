// Identifica o visitante para os limites de tentativas.
//
// O site fica atrás do Cloudflare: para o Traefik (e para req.ip) quem conecta
// é o servidor do Cloudflare, o mesmo para muitos visitantes. O IP de verdade
// vem em CF-Connecting-IP, aceito só quando a conexão veio mesmo do Cloudflare;
// de qualquer outra origem o cabeçalho pode ser inventado e é ignorado.
const net = require('net');

// https://www.cloudflare.com/ips/ (conferido em 25/12/2026)
const CLOUDFLARE = [
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18',
  '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17',
  '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
  '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32',
  '2a06:98c0::/29', '2c0f:f248::/32'
];
const cloudflare = new net.BlockList();
for (const range of CLOUDFLARE) {
  const [address, prefix] = range.split('/');
  cloudflare.addSubnet(address, Number(prefix), net.isIPv6(address) ? 'ipv6' : 'ipv4');
}

const plain = (ip) => String(ip || '').trim().replace(/^::ffff:(?=\d+\.)/i, '');
const isCloudflare = (ip) => net.isIP(ip) !== 0 && cloudflare.check(ip, net.isIPv6(ip) ? 'ipv6' : 'ipv4');

// Uma conexão IPv6 costuma ter um /64 inteiro: contar por endereço deixaria
// trocar de IP a cada tentativa.
function groupIpv6(ip) {
  if (!net.isIPv6(ip)) return ip;
  const [head, tail] = ip.toLowerCase().split('%')[0].split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const full = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
  return `${full.slice(0, 4).map(h => h.replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

let warned = false;

module.exports = function clientKey(req) {
  const ip = plain(req.ip);
  const visitor = plain(req.headers?.['cf-connecting-ip']);
  if (visitor && net.isIP(visitor)) {
    if (isCloudflare(ip)) return groupIpv6(visitor);
    if (!warned) {
      warned = true;
      console.warn(`AVISO: CF-Connecting-IP recebido de ${ip || '?'}, que não é do Cloudflare. Se todos os visitantes chegam por esse endereço, os limites de tentativas estão contando todos juntos.`);
    }
  }
  return groupIpv6(ip) || 'unknown';
};
