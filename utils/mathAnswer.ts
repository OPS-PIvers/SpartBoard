export const MATH_ATTR = 'data-math';

export function tidyAsciiMath(ascii: string): string {
  let out = ascii;
  for (let prev = ''; prev !== out;) {
    prev = out;
    out = out.replace(/\(\(([^()]*)\)\)/g, '($1)');
  }
  return out
    .replace(/(?<![A-Za-z])\((\d+(?:\.\d+)?|[A-Za-z])\)(?=\/)/g, '$1')
    .replace(/(?<=\/)\((\d+(?:\.\d+)?|[A-Za-z])\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}
