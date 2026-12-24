import { BlockList, isIP } from 'net';

export const GOOGLE_PROXY_RANGES: readonly string[] = [
  '64.233.160.0/19',
  '66.102.0.0/20',
  '66.249.64.0/19',
  '74.125.0.0/16',
  '142.250.0.0/15',
  '172.253.0.0/16',
  '192.178.0.0/15',
  '2001:4860::/32',
];

const googleProxies = new BlockList();
for (const range of GOOGLE_PROXY_RANGES) {
  const [network, prefix] = range.split('/');
  googleProxies.addSubnet(
    network,
    Number(prefix),
    isIP(network) === 6 ? 'ipv6' : 'ipv4'
  );
}

function unmapped(hop: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(hop);
  return mapped ? mapped[1] : hop;
}

export function isGoogleProxy(hop: string): boolean {
  const address = unmapped(hop);
  const family = isIP(address);
  if (family === 0) return false;
  return googleProxies.check(address, family === 6 ? 'ipv6' : 'ipv4');
}

export function clientKey(forwarded: unknown, ip: unknown): string {
  const hops = (typeof forwarded === 'string' ? forwarded : '')
    .split(',')
    .map((h) => h.trim())
    .filter(Boolean);
  if (hops.length === 0) return typeof ip === 'string' && ip ? ip : 'unknown';
  let index = hops.length - 1;
  while (index > 0 && isGoogleProxy(hops[index])) index -= 1;
  return hops[index];
}
