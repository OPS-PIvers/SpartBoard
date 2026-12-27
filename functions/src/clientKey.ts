import { BlockList, isIP } from 'net';

export const HOSTING_EGRESS_RANGES: readonly string[] = [
  '66.249.64.0/19',
  '2001:4860::/32',
];

const hostingEgress = new BlockList();
for (const range of HOSTING_EGRESS_RANGES) {
  const [network, prefix] = range.split('/');
  hostingEgress.addSubnet(
    network,
    Number(prefix),
    isIP(network) === 6 ? 'ipv6' : 'ipv4'
  );
}

function withoutPort(hop: string): string {
  const bracketed = /^\[([^\]]+)\](?::\d+)?$/.exec(hop);
  if (bracketed) return bracketed[1];
  const v4WithPort = /^(\d+\.\d+\.\d+\.\d+):\d+$/.exec(hop);
  return v4WithPort ? v4WithPort[1] : hop;
}

export function isHostingEgress(hop: string): boolean {
  const address = withoutPort(hop);
  const family = isIP(address);
  if (family === 0) return false;
  return hostingEgress.check(address, family === 6 ? 'ipv6' : 'ipv4');
}

function forwardedHops(forwarded: unknown): string[] {
  return (typeof forwarded === 'string' ? forwarded : '')
    .split(',')
    .map((h) => h.trim())
    .filter(Boolean);
}

export function clientKey(forwarded: unknown, ip: unknown): string {
  return (
    forwardedHops(forwarded).at(-1) ??
    (typeof ip === 'string' && ip ? ip : 'unknown')
  );
}

export function hostingClientKey(forwarded: unknown, ip: unknown): string {
  const hops = forwardedHops(forwarded);
  if (hops.length >= 2 && isHostingEgress(hops[hops.length - 1])) {
    return hops[hops.length - 2];
  }
  return clientKey(forwarded, ip);
}
