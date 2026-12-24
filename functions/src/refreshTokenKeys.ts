import { decryptWithPassphrase, encryptWithPassphrase } from './cryptoHelpers';

export interface RefreshTokenKey {
  value(): string;
}

export interface RefreshTokenKeyring {
  readonly current: number;
  readonly keys: ReadonlyMap<number, RefreshTokenKey>;
}

export interface SealedRefreshToken {
  ciphertext: string;
  keyVersion: number;
}

export const UNVERSIONED_KEY_VERSION = 1;

export function refreshTokenKeyring(
  keys: Readonly<Record<number, RefreshTokenKey>>,
  current: number
): RefreshTokenKeyring {
  const map = new Map(
    Object.entries(keys).map(([version, key]) => [Number(version), key])
  );
  if (!map.has(current))
    throw new Error(`No refresh token key for current version ${current}`);
  return { current, keys: map };
}

export function storedKeyVersion(raw: unknown): number | null {
  if (raw === undefined) return UNVERSIONED_KEY_VERSION;
  return typeof raw === 'number' && Number.isInteger(raw) && raw > 0
    ? raw
    : null;
}

export function sealRefreshToken(
  ring: RefreshTokenKeyring,
  plaintext: string
): SealedRefreshToken {
  const key = ring.keys.get(ring.current);
  if (!key)
    throw new Error(`No refresh token key for current version ${ring.current}`);
  return {
    ciphertext: encryptWithPassphrase(plaintext, key.value()),
    keyVersion: ring.current,
  };
}

export function openRefreshToken(
  ring: RefreshTokenKeyring,
  ciphertext: string,
  keyVersion: number
): string {
  const key = ring.keys.get(keyVersion);
  if (!key) throw new Error(`No refresh token key for version ${keyVersion}`);
  return decryptWithPassphrase(ciphertext, key.value());
}

export function needsKeyUpgrade(
  ring: RefreshTokenKeyring,
  keyVersion: number
): boolean {
  return keyVersion !== ring.current;
}
