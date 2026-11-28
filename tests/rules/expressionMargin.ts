// Rules-test helper: ANDs a fixed-cost probe onto rules so a budget test fails before the 1,000-expression limit does.

/** Balanced `1 == 1` conjunction; each term costs about 5 of Firestore's 1,000 expressions (200 terms alone exhaust it). */
const probe = (terms: number): string =>
  terms === 1
    ? '1 == 1'
    : `(${probe(Math.floor(terms / 2))} && ${probe(terms - Math.floor(terms / 2))})`;

/** Closing brace index for the block opened by the first `{` at or after `from` (past the match header's own braces). */
function blockEnd(rules: string, from: number): number {
  let depth = 0;
  for (let i = rules.indexOf('{', from); i < rules.length; i++) {
    if (rules[i] === '{') depth++;
    else if (rules[i] === '}' && --depth === 0) return i;
  }
  throw new Error('Unclosed rules block');
}

/** ANDs `terms` probe terms last onto every allow in each named block; only the granting allow reaches its probe. */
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
