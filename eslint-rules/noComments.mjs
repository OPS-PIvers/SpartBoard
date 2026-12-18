import { readFileSync } from 'fs';
import { dirname, join, relative, sep } from 'path';
import { fileURLToPath } from 'url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export const EXEMPT =
  /eslint-|@ts-|prettier-ignore|istanbul|c8 |\/\/\/ <|@license|@preserve|^\/\*!|^#!|no-tour-anchor|allow-popover|@vitest-environment|@deprecated|@type\b|@internal|webpackChunk|vite-ignore|@jsx|@refresh|biome-|cspell|@vitest|@jest|codecov|NOSONAR|lgtm|codeql|v8 ignore|__PURE__|#__|\ballow-[a-z-]+|Generated (from|by)|@satisfies|@template|@typedef|@import/i;

export function commentBlocks(comments) {
  const blocks = [];
  let prev = null;
  for (const c of comments) {
    if (EXEMPT.test(c.value) || EXEMPT.test('//' + c.value)) {
      prev = null;
      continue;
    }
    if (
      prev &&
      c.type === 'Line' &&
      prev.type === 'Line' &&
      c.loc.start.line === prev.loc.end.line + 1
    ) {
      blocks[blocks.length - 1].end = c.loc.end;
    } else {
      blocks.push({ start: c.loc.start, end: c.loc.end });
    }
    prev = c;
  }
  return blocks;
}

let baseline;
const loadBaseline = () =>
  (baseline ??= JSON.parse(
    readFileSync(join(root, 'eslint-rules/commentBaseline.json'), 'utf8')
  ));

const rule = {
  meta: {
    type: 'suggestion',
    schema: [],
    messages: {
      banned:
        'Comments are banned. Delete it, or move a lasting decision to docs/adr. See the delete-comment skill.',
      stale:
        'Comment baseline is {{allowed}} but this file has {{actual}}. Run `pnpm run comments:baseline` to lower it.',
    },
  },
  create(context) {
    if (context.filename.endsWith('.d.ts')) return {};
    const file = relative(root, context.filename).split(sep).join('/');
    return {
      'Program:exit'(node) {
        const blocks = commentBlocks(context.sourceCode.getAllComments());
        const allowed = loadBaseline()[file] ?? 0;
        if (blocks.length > allowed) {
          for (const b of blocks.slice(allowed - blocks.length)) {
            context.report({
              loc: { start: b.start, end: b.end },
              messageId: 'banned',
            });
          }
        } else if (blocks.length < allowed) {
          context.report({
            node,
            loc: { line: 1, column: 0 },
            messageId: 'stale',
            data: { allowed, actual: blocks.length },
          });
        }
      },
    };
  },
};

export default {
  files: ['**/*.{ts,tsx}'],
  plugins: { local: { rules: { 'no-comments': rule } } },
  rules: { 'local/no-comments': 'error' },
};
