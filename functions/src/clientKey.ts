/** The caller as the platform saw it: the last X-Forwarded-For hop is appended by Google's front end; earlier ones are the caller's to forge. */
export function clientKey(forwarded: unknown, ip: unknown): string {
  const hops = (typeof forwarded === 'string' ? forwarded : '')
    .split(',')
    .map((h) => h.trim())
    .filter(Boolean);
  return hops.at(-1) ?? (typeof ip === 'string' && ip ? ip : 'unknown');
}
