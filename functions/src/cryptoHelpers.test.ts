import { describe, expect, it } from 'vitest';
import {
  decryptWithPassphrase,
  encryptWithPassphrase,
  hmacSha1Base64,
  hmacSha256Hex,
} from './cryptoHelpers';

const LONG_KEY =
  'a much longer secret value 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

const CRYPTO_JS_HMAC_VECTORS: ReadonlyArray<{
  message: string;
  key: string;
  sha256Hex: string;
  sha1Base64: string;
}> = [
  {
    message: 'asn:uid123:assign-9',
    key: 'test-hmac-secret',
    sha256Hex:
      '8e13a67c0c65728cdf48b45de1c690fed4e85f93a848c205705f7a5b5283752a',
    sha1Base64: '72MVWK2mGdRdCYuP97IjMgoNcqQ=',
  },
  {
    message: 'sid:test:student@orono.k12.mn.us',
    key: 'k',
    sha256Hex:
      'dcef6b38b3f1348166e38b107c5d426467049bf85325357a9ce8fbd5a475cfdf',
    sha1Base64: 'mJKY2fLBYlLdXW7I5IxAIfNwuys=',
  },
  {
    message: 'schoology-sub:abc-DEF_123',
    key: LONG_KEY,
    sha256Hex:
      '81f852c4a5547be8ca83178062ed5afdacd36cdb79d3b2b12db7122607c4978c',
    sha1Base64: 'DMxOLQOkwRJAXseY9xmRl4W/XtA=',
  },
  {
    message: '',
    key: 'secret',
    sha256Hex:
      'f9e66e179b6747ae54108f82f8ade8b3c25d76fd30afde6c395822c530196169',
    sha1Base64: 'Ja9hdKD87MTTRmgKcrfOZEuaiOg=',
  },
  {
    message: 'café ✓ 日本 😀',
    key: 'clé 🔑',
    sha256Hex:
      '8d57efafb9390b256c6db46e6755cf859a1103eb8fd246600f7f4951f6253531',
    sha1Base64: '3KfjN7ETxegiEP8PrTdqurikMmU=',
  },
];

const CRYPTO_JS_AES_VECTORS: ReadonlyArray<{
  plaintext: string;
  passphrase: string;
  ciphertext: string;
}> = [
  {
    plaintext: '1//0gRefreshTokenExample-abc_DEF',
    passphrase: 'refresh-key',
    ciphertext:
      'U2FsdGVkX19l9CP5SfBg75qnNVoSuBfaFsW9lZGKh3u9WsHnmxJ+8cPhM+Ps9GFpeBr1jQXRY2++oGF/zyGvyw==',
  },
  {
    plaintext: 'é 😀 token',
    passphrase: 'clé 🔑',
    ciphertext: 'U2FsdGVkX1+nB5QiChWqAdHrgmjudg/vZev80LXpA+o=',
  },
  {
    plaintext: 'x'.repeat(100),
    passphrase: 'k2',
    ciphertext:
      'U2FsdGVkX1+SMDbmPIiKIwpR5ZL9gfiGW6WPt8RoNlNeDQsaisjGPLR24HYnnHTw6eHKTCeQk0ChCBgw2CpviXmtMcsgomPUSNWbxWJqFr0HuIGF5cpX6mTX2mk8SoZ6BGO7tLs4asQqhzCGVYmzVeTlG1Z1Yi8ueK0o2tczCtM=',
  },
];

describe('hmac helpers match crypto-js 4.2.0 output', () => {
  it.each(CRYPTO_JS_HMAC_VECTORS)(
    'HMAC-SHA256 hex of $message',
    ({ message, key, sha256Hex }) => {
      expect(hmacSha256Hex(message, key)).toBe(sha256Hex);
    }
  );

  it.each(CRYPTO_JS_HMAC_VECTORS)(
    'HMAC-SHA1 base64 of $message',
    ({ message, key, sha1Base64 }) => {
      expect(hmacSha1Base64(message, key)).toBe(sha1Base64);
    }
  );
});

describe('passphrase AES matches crypto-js 4.2.0 AES.encrypt', () => {
  it.each(CRYPTO_JS_AES_VECTORS)(
    'decrypts a crypto-js ciphertext of $plaintext',
    ({ plaintext, passphrase, ciphertext }) => {
      expect(decryptWithPassphrase(ciphertext, passphrase)).toBe(plaintext);
    }
  );

  it('writes the OpenSSL salted format with a fresh salt each time', () => {
    const first = encryptWithPassphrase('1//refresh', 'key');
    const second = encryptWithPassphrase('1//refresh', 'key');
    expect(first.startsWith('U2FsdGVkX1')).toBe(true);
    expect(first).not.toBe(second);
    expect(decryptWithPassphrase(first, 'key')).toBe('1//refresh');
    expect(decryptWithPassphrase(second, 'key')).toBe('1//refresh');
  });

  it('round-trips non-ASCII text', () => {
    const plaintext = 'é 😀 token';
    expect(
      decryptWithPassphrase(
        encryptWithPassphrase(plaintext, 'clé 🔑'),
        'clé 🔑'
      )
    ).toBe(plaintext);
  });

  it('throws on a wrong passphrase', () => {
    expect(() =>
      decryptWithPassphrase(CRYPTO_JS_AES_VECTORS[0].ciphertext, 'wrong-key')
    ).toThrow();
  });

  it('throws on text that is not a salted ciphertext', () => {
    expect(() => decryptWithPassphrase('not-a-ciphertext', 'key')).toThrow();
    expect(() => decryptWithPassphrase('', 'key')).toThrow();
  });
});
