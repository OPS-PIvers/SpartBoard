import { describe, expect, it } from 'vitest';
import { decryptWithPassphrase, encryptWithPassphrase } from './cryptoHelpers';
import {
  needsKeyUpgrade,
  openRefreshToken,
  RefreshTokenKeyUnavailableError,
  refreshTokenKeyring,
  sealRefreshToken,
  storedKeyVersion,
} from './refreshTokenKeys';

const OLD_KEY = { value: () => 'old-passphrase' };
const NEW_KEY = { value: () => 'new-passphrase' };

const singleKeyRing = refreshTokenKeyring({ 1: OLD_KEY }, 1);
const rotatedRing = refreshTokenKeyring({ 1: OLD_KEY, 2: NEW_KEY }, 2);

describe('storedKeyVersion', () => {
  it('reads a token with no version as version 1', () => {
    expect(storedKeyVersion(undefined)).toBe(1);
  });

  it('keeps a positive whole version', () => {
    expect(storedKeyVersion(2)).toBe(2);
  });

  it.each([0, -1, 1.5, '1', null, Number.NaN])(
    'refuses %p as a version',
    (raw) => {
      expect(storedKeyVersion(raw)).toBeNull();
    }
  );
});

describe('refreshTokenKeyring', () => {
  it('refuses a current version with no key', () => {
    expect(() => refreshTokenKeyring({ 1: OLD_KEY }, 2)).toThrow();
  });
});

describe('sealing and opening refresh tokens', () => {
  it('opens a token with no version exactly as the single key did before', () => {
    const legacy = encryptWithPassphrase('refresh-legacy', OLD_KEY.value());
    const version = storedKeyVersion(undefined);
    expect(version).toBe(1);
    expect(openRefreshToken(singleKeyRing, legacy, version as number)).toBe(
      'refresh-legacy'
    );
    expect(needsKeyUpgrade(singleKeyRing, version as number)).toBe(false);
  });

  it('seals with the current version in the same format', () => {
    const sealed = sealRefreshToken(singleKeyRing, 'refresh-1');
    expect(sealed.keyVersion).toBe(1);
    expect(decryptWithPassphrase(sealed.ciphertext, OLD_KEY.value())).toBe(
      'refresh-1'
    );
  });

  it('opens an old-key token after the current key moves on and flags it for upgrade', () => {
    const oldToken = sealRefreshToken(singleKeyRing, 'refresh-old');
    expect(
      openRefreshToken(rotatedRing, oldToken.ciphertext, oldToken.keyVersion)
    ).toBe('refresh-old');
    expect(needsKeyUpgrade(rotatedRing, oldToken.keyVersion)).toBe(true);
  });

  it('opens a new-key token and needs no upgrade', () => {
    const newToken = sealRefreshToken(rotatedRing, 'refresh-new');
    expect(newToken.keyVersion).toBe(2);
    expect(decryptWithPassphrase(newToken.ciphertext, NEW_KEY.value())).toBe(
      'refresh-new'
    );
    expect(
      openRefreshToken(rotatedRing, newToken.ciphertext, newToken.keyVersion)
    ).toBe('refresh-new');
    expect(needsKeyUpgrade(rotatedRing, newToken.keyVersion)).toBe(false);
  });

  it('upgrading re-seals an old-key token under the new key', () => {
    const oldToken = sealRefreshToken(singleKeyRing, 'refresh-old');
    const plaintext = openRefreshToken(
      rotatedRing,
      oldToken.ciphertext,
      oldToken.keyVersion
    );
    const upgraded = sealRefreshToken(rotatedRing, plaintext);
    expect(upgraded.keyVersion).toBe(2);
    expect(
      openRefreshToken(rotatedRing, upgraded.ciphertext, upgraded.keyVersion)
    ).toBe('refresh-old');
  });

  it('refuses a version with no key', () => {
    const token = sealRefreshToken(singleKeyRing, 'refresh-1');
    expect(() => openRefreshToken(singleKeyRing, token.ciphertext, 3)).toThrow(
      RefreshTokenKeyUnavailableError
    );
  });

  it('refuses to seal or open with an empty secret', () => {
    const token = sealRefreshToken(singleKeyRing, 'refresh-1');
    const unboundRing = refreshTokenKeyring({ 1: { value: () => '' } }, 1);
    expect(() => sealRefreshToken(unboundRing, 'refresh-1')).toThrow(
      RefreshTokenKeyUnavailableError
    );
    expect(() =>
      openRefreshToken(unboundRing, token.ciphertext, token.keyVersion)
    ).toThrow(RefreshTokenKeyUnavailableError);
  });

  it('fails to open a token under the wrong version key', () => {
    const newToken = sealRefreshToken(rotatedRing, 'refresh-new');
    const openUnderOldKey = () => {
      try {
        return openRefreshToken(rotatedRing, newToken.ciphertext, 1);
      } catch {
        return null;
      }
    };
    expect(openUnderOldKey()).not.toBe('refresh-new');
  });
});
