import type { SchoologyApiCredentials } from './restClient';

export function schoologyApiCredentials(
  key: string,
  secret: string
): SchoologyApiCredentials | null {
  const creds = { consumerKey: key.trim(), consumerSecret: secret.trim() };
  return creds.consumerKey &&
    creds.consumerSecret &&
    !/placeholder/i.test(creds.consumerKey)
    ? creds
    : null;
}
