export type Matrix = [number, number, number, number, number, number];

export function multiply(m: Matrix, n: readonly number[]): Matrix {
  return [
    n[0] * m[0] + n[1] * m[2],
    n[0] * m[1] + n[1] * m[3],
    n[2] * m[0] + n[3] * m[2],
    n[2] * m[1] + n[3] * m[3],
    n[4] * m[0] + n[5] * m[2] + m[4],
    n[4] * m[1] + n[5] * m[3] + m[5],
  ];
}

export const isMatrix = (value: unknown): value is number[] =>
  Array.isArray(value) &&
  value.length >= 6 &&
  value.slice(0, 6).every((n) => typeof n === 'number' && Number.isFinite(n));
