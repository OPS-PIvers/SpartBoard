export const getRandomInt = (max: number): number => {
  if (max <= 0) {
    throw new Error('max must be greater than 0');
  }

  const cryptoAPI =
    typeof globalThis !== 'undefined' && globalThis.crypto
      ? globalThis.crypto
      : typeof window !== 'undefined' && window.crypto
        ? window.crypto
        : null;

  if (!cryptoAPI || !cryptoAPI.getRandomValues) {
    return Math.floor(Math.random() * max);
  }

  const randomBuffer = new Uint32Array(1);
  const UINT32_MAX = 0xffffffff;
  const limit = Math.floor((UINT32_MAX + 1) / max) * max - 1;

  while (true) {
    cryptoAPI.getRandomValues(randomBuffer);
    const value = randomBuffer[0];
    if (value <= limit) {
      return value % max;
    }
  }
};

export const shuffleArray = <T>(array: T[]): T[] => {
  const result = [...array];
  for (let i = result.length - 1; i > 0; i--) {
    const j = getRandomInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
};

export const generateSecureSessionCode = (): string => {
  const cryptoAPI =
    typeof globalThis !== 'undefined' && globalThis.crypto
      ? globalThis.crypto
      : typeof window !== 'undefined' && window.crypto
        ? window.crypto
        : null;

  if (cryptoAPI && typeof cryptoAPI.randomUUID === 'function') {
    return cryptoAPI.randomUUID().substring(0, 6).toUpperCase();
  }

  return Math.random()
    .toString(36)
    .substring(2, 8)
    .toUpperCase()
    .padEnd(6, '0');
};
