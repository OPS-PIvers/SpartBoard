import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
} from 'node:crypto';

const OPENSSL_SALTED_PREFIX = Buffer.from('Salted__', 'latin1');
const SALT_BYTES = 8;
const AES_KEY_BYTES = 32;
const AES_IV_BYTES = 16;
const AES_BLOCK_BYTES = 16;
const HEADER_BYTES = OPENSSL_SALTED_PREFIX.length + SALT_BYTES;

export function hmacSha256Hex(message: string, key: string): string {
  return createHmac('sha256', key).update(message, 'utf8').digest('hex');
}

export function hmacSha1Base64(message: string, key: string): string {
  return createHmac('sha1', key).update(message, 'utf8').digest('base64');
}

function deriveOpenSslKeyAndIv(
  passphrase: string,
  salt: Buffer
): { key: Buffer; iv: Buffer } {
  const password = Buffer.from(passphrase, 'utf8');
  const blocks: Buffer[] = [];
  let previous = Buffer.alloc(0);
  let derivedLength = 0;
  while (derivedLength < AES_KEY_BYTES + AES_IV_BYTES) {
    previous = createHash('md5')
      .update(previous)
      .update(password)
      .update(salt)
      .digest();
    blocks.push(previous);
    derivedLength += previous.length;
  }
  const derived = Buffer.concat(blocks);
  return {
    key: derived.subarray(0, AES_KEY_BYTES),
    iv: derived.subarray(AES_KEY_BYTES, AES_KEY_BYTES + AES_IV_BYTES),
  };
}

export function encryptWithPassphrase(
  plaintext: string,
  passphrase: string
): string {
  const salt = randomBytes(SALT_BYTES);
  const { key, iv } = deriveOpenSslKeyAndIv(passphrase, salt);
  const cipher = createCipheriv('aes-256-cbc', key, iv);
  const body = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  return Buffer.concat([OPENSSL_SALTED_PREFIX, salt, body]).toString('base64');
}

export function decryptWithPassphrase(
  ciphertext: string,
  passphrase: string
): string {
  const raw = Buffer.from(ciphertext, 'base64');
  const body = raw.subarray(HEADER_BYTES);
  if (
    !raw
      .subarray(0, OPENSSL_SALTED_PREFIX.length)
      .equals(OPENSSL_SALTED_PREFIX) ||
    body.length === 0 ||
    body.length % AES_BLOCK_BYTES !== 0
  ) {
    throw new Error('Ciphertext is not in the OpenSSL salted format');
  }
  const salt = raw.subarray(OPENSSL_SALTED_PREFIX.length, HEADER_BYTES);
  const { key, iv } = deriveOpenSslKeyAndIv(passphrase, salt);
  const decipher = createDecipheriv('aes-256-cbc', key, iv);
  const plaintext = Buffer.concat([decipher.update(body), decipher.final()]);
  return new TextDecoder('utf-8', { fatal: true }).decode(plaintext);
}
