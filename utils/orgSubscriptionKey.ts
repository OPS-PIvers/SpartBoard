export function orgSubscriptionKey(
  shouldSubscribe: boolean,
  orgId: string | null
): string {
  return `${shouldSubscribe}:${orgId ?? ''}`;
}

export function orgIdFromKey(key: string): string {
  return key.slice(key.indexOf(':') + 1);
}

export function shouldClearOnOrgKeyChange(
  shouldSubscribe: boolean,
  orgId: string | null,
  prevKey: string
): boolean {
  return !shouldSubscribe || orgId !== orgIdFromKey(prevKey);
}
