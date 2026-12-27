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

export class RefreshTokenKeyUnavailableError extends Error {
  constructor(readonly keyVersion: number) {
    super(`No refresh token key is available for version ${keyVersion}`);
    this.name = 'RefreshTokenKeyUnavailableError';
  }
}

function passphraseFor(ring: RefreshTokenKeyring, keyVersion: number): string {
  const passphrase = ring.keys.get(keyVersion)?.value();
  if (!passphrase) throw new RefreshTokenKeyUnavailableError(keyVersion);
  return passphrase;
}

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
  return {
    ciphertext: encryptWithPassphrase(
      plaintext,
      passphraseFor(ring, ring.current)
    ),
    keyVersion: ring.current,
  };
}

export function openRefreshToken(
  ring: RefreshTokenKeyring,
  ciphertext: string,
  keyVersion: number
): string {
  return decryptWithPassphrase(ciphertext, passphraseFor(ring, keyVersion));
}

export function needsKeyUpgrade(
  ring: RefreshTokenKeyring,
  keyVersion: number
): boolean {
  return keyVersion !== ring.current;
}
