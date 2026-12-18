import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  getRandomInt,
  shuffleArray,
  generateSecureSessionCode,
} from '@/utils/randomHelpers';

describe('randomHelpers', () => {
  const originalCryptoDescriptor = Object.getOwnPropertyDescriptor(
    globalThis,
    'crypto'
  );
  const originalMathRandom = Math.random;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    if (originalCryptoDescriptor) {
      Object.defineProperty(globalThis, 'crypto', originalCryptoDescriptor);
    } else {
      // If it didn't exist originally, delete it
      // eslint-disable-next-line @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access
      delete (globalThis as any).crypto;
    }
    Math.random = originalMathRandom;
  });

  describe('getRandomInt', () => {
    it('throws an error if max <= 0', () => {
      expect(() => getRandomInt(0)).toThrow('max must be greater than 0');
      expect(() => getRandomInt(-5)).toThrow('max must be greater than 0');
    });

    it('returns a number between 0 and max (exclusive) using crypto API', () => {
      const mockGetRandomValues = vi
        .fn()
        .mockImplementation((array: Uint32Array) => {
          array[0] = 42;
          return array;
        });

      Object.defineProperty(globalThis, 'crypto', {
        value: {
          getRandomValues: mockGetRandomValues,
        },
        configurable: true,
      });

      const max = 100;
      const result = getRandomInt(max);
      expect(result).toBe(42 % 100);
      expect(mockGetRandomValues).toHaveBeenCalled();
    });

    it('falls back to Math.random() if crypto API is not available', () => {
      Object.defineProperty(globalThis, 'crypto', {
        value: undefined,
        configurable: true,
      });

      const mockMathRandom = vi.fn().mockReturnValue(0.5);
      Math.random = mockMathRandom;

      const max = 10;
      const result = getRandomInt(max);

      expect(result).toBe(5);
      expect(mockMathRandom).toHaveBeenCalled();
    });

    it('handles rejection sampling correctly', () => {
      const max = 100;
      const UINT32_MAX = 0xffffffff;
      const limit = Math.floor((UINT32_MAX + 1) / max) * max - 1;

      const mockGetRandomValues = vi
        .fn()
        .mockImplementationOnce((array: Uint32Array) => {
          array[0] = limit + 1;
          return array;
        })
        .mockImplementationOnce((array: Uint32Array) => {
          array[0] = 42;
          return array;
        });

      Object.defineProperty(globalThis, 'crypto', {
        value: {
          getRandomValues: mockGetRandomValues,
        },
        configurable: true,
      });

      const result = getRandomInt(max);

      expect(mockGetRandomValues).toHaveBeenCalledTimes(2);
      expect(result).toBe(42 % max);
    });
  });

  describe('shuffleArray', () => {
    it('returns a new array with the same elements', () => {
      const original = [1, 2, 3, 4, 5];
      const result = shuffleArray(original);

      expect(result).not.toBe(original);
      expect(result.length).toBe(original.length);
      expect([...result].sort()).toEqual([...original].sort());
    });

    it('handles an empty array', () => {
      const original: number[] = [];
      const result = shuffleArray(original);

      expect(result).toEqual([]);
      expect(result).not.toBe(original);
    });

    it('handles a single-element array', () => {
      const original = [42];
      const result = shuffleArray(original);

      expect(result).toEqual([42]);
      expect(result).not.toBe(original);
    });
  });

  describe('generateSecureSessionCode', () => {
    it('returns a 6-character uppercase string using crypto.randomUUID', () => {
      const mockRandomUUID = vi
        .fn()
        .mockReturnValue('12345678-abcd-efgh-ijkl-mnopqrstuvwx');

      Object.defineProperty(globalThis, 'crypto', {
        value: {
          randomUUID: mockRandomUUID,
        },
        configurable: true,
      });

      const result = generateSecureSessionCode();

      expect(mockRandomUUID).toHaveBeenCalled();
      expect(result).toBe('123456');
      expect(result.length).toBe(6);
    });

    it('falls back to Math.random() strategy if crypto.randomUUID is not available', () => {
      Object.defineProperty(globalThis, 'crypto', {
        value: undefined,
        configurable: true,
      });

      const mockMathRandom = vi.fn().mockReturnValue(0.123456789);
      Math.random = mockMathRandom;

      const result = generateSecureSessionCode();

      expect(mockMathRandom).toHaveBeenCalled();
      expect(result).toBe('4FZZZX');
    });

    it('pads the end with 0s if Math.random string is too short', () => {
      Object.defineProperty(globalThis, 'crypto', {
        value: undefined,
        configurable: true,
      });

      const mockMathRandom = vi.fn().mockReturnValue(0);
      Math.random = mockMathRandom;

      const result = generateSecureSessionCode();

      expect(mockMathRandom).toHaveBeenCalled();
      expect(result).toBe('000000');
      expect(result.length).toBe(6);
    });
  });
});
