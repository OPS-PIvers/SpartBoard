export const POLL_CODE_LENGTH = 5;

const POLL_CODE_ALPHABET = 'ACDEFGHJKMNPQRTUVWXY34679';

export const normalizePollCode = (code: string): string =>
  code
    .trim()
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase();

export const generatePollCode = (length: number = POLL_CODE_LENGTH): string => {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj?.getRandomValues) {
    throw new Error(
      'No secure random source available — Web Crypto API is required to generate poll join codes.'
    );
  }
  const alphabetSize = POLL_CODE_ALPHABET.length;
  const ceiling = 256 - (256 % alphabetSize);
  let code = '';
  while (code.length < length) {
    const bytes = new Uint8Array(length);
    cryptoObj.getRandomValues(bytes);
    for (const byte of bytes) {
      if (byte >= ceiling) continue;
      code += POLL_CODE_ALPHABET[byte % alphabetSize];
      if (code.length === length) break;
    }
  }
  return code;
};

export const buildPollJoinUrl = (code: string): string =>
  `${window.location.origin}/poll?code=${code}`;
