import { describe, it, expect } from 'vitest';
import { toQrHex } from './qrColors';

describe('toQrHex', () => {
  it.each([
    ['#f00', 'ff0000'],
    ['ff0000', 'ff0000'],
    ['#ff000080', 'ff0000'],
    ['12345678', '123456'],
    ['#1234567', '000000'],
    ['red', '000000'],
    [undefined, '000000'],
  ])('reads %s as %s', (color, expected) => {
    expect(toQrHex(color, '000000')).toBe(expected);
  });
});
