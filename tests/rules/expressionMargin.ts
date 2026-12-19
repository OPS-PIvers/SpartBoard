const probe = (terms: number): string =>
  terms === 1
    ? '1 == 1'
    : `(${probe(Math.floor(terms / 2))} && ${probe(terms - Math.floor(terms / 2))})`;

function blockEnd(rules: string, from: number): number {
  let depth = 0;
  for (let i = rules.indexOf('{', from); i < rules.length; i++) {
    if (rules[i] === '{') depth++;
    else if (rules[i] === '}' && --depth === 0) return i;
  }
  throw new Error('Unclosed rules block');
}

export function withExpressionMargin(
  rules: string,
  blocks: readonly string[],
  terms: number
): string {
  let out = rules;
  for (const header of blocks) {
    const start = out.indexOf(header);
    if (start < 0) throw new Error(`No rules block "${header}"`);
    const end = blockEnd(out, start + header.length);
    let count = 0;
    const body = out
      .slice(start, end)
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(
        /(allow [a-z, ]+: if )([^;]*);/g,
        (_m, head: string, expr: string) => {
          count++;
          return `${head}(${expr}) && (${probe(terms)});`;
        }
      );
    if (count === 0) throw new Error(`No allow statements in "${header}"`);
    out = out.slice(0, start) + body + out.slice(end);
  }
  return out;
}
