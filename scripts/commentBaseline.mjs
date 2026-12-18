import { execFileSync } from 'child_process';
import { readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import * as parser from '@typescript-eslint/parser';
import { commentBlocks } from '../eslint-rules/noComments.mjs';

const root = join(import.meta.dirname, '..');
const scope =
  /^(?!scripts\/|\.github\/scripts\/|remotion\/|tests\/fixtures\/eslintWorkerMemoryProbe|functions\/(?!src\/)|extension\/node_modules)(.*\.(ts|tsx))$/;
const files = execFileSync('git', ['ls-files', '*.ts', '*.tsx'], {
  cwd: root,
  maxBuffer: 1 << 28,
})
  .toString()
  .trim()
  .split('\n')
  .filter(
    (f) => scope.test(f) && !f.endsWith('.d.ts') && !f.endsWith('.config.ts')
  );

const baseline = {};
for (const f of files) {
  const { ast } = parser.parseForESLint(readFileSync(join(root, f), 'utf8'), {
    comment: true,
    loc: true,
    range: true,
    ecmaFeatures: { jsx: true },
    filePath: f,
  });
  const n = commentBlocks(ast.comments).length;
  if (n > 0) baseline[f] = n;
}
const sorted = Object.fromEntries(
  Object.entries(baseline).sort(([a], [b]) => (a < b ? -1 : 1))
);
writeFileSync(
  join(root, 'eslint-rules/commentBaseline.json'),
  JSON.stringify(sorted, null, 2) + '\n'
);
const total = Object.values(sorted).reduce((a, b) => a + b, 0);
console.log(
  `${Object.keys(sorted).length} files, ${total} comment blocks in the baseline`
);
