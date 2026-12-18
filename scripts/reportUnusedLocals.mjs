// Counts unused-code errors (TS6133, TS6192, TS6196, TS6198) per folder and never fails the build.
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const CODES = ['TS6133', 'TS6192', 'TS6196', 'TS6198'];
const CONFIGS = [
  'tsconfig.unused.json',
  'functions/tsconfig.unused.json',
  'extension/tsconfig.unused.json',
];
const NESTED = new Set(['functions', 'extension']);
const line = /^(.+?)\((\d+),(\d+)\): error (TS\d+):/;

const counts = new Map();
const status = [];
for (const config of CONFIGS) {
  const run = spawnSync(
    process.execPath,
    [
      'node_modules/typescript-7/bin/tsc',
      '--noEmit',
      '--pretty',
      'false',
      '-p',
      config,
    ],
    { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 }
  );
  const stdout = run.stdout ?? '';
  let other = 0;
  for (const text of stdout.split('\n')) {
    const m = line.exec(text);
    if (m && !CODES.includes(m[4])) other += 1;
    if (!m || !CODES.includes(m[4])) continue;
    const parts = m[1].replaceAll('\\', '/').split('/');
    const folder = (
      NESTED.has(parts[0]) ? parts.slice(0, 2) : parts.slice(0, 1)
    ).join('/');
    const row =
      counts.get(folder) ?? Object.fromEntries(CODES.map((c) => [c, 0]));
    row[m[4]] += 1;
    counts.set(folder, row);
  }
  const exit = run.status ?? `no exit (${run.error?.message ?? run.signal})`;
  status.push(
    stdout.trim() === '' && run.status !== 0
      ? `config ${config}: report unavailable (tsc exit ${exit})`
      : `config ${config}: tsc exit ${exit}, ${other} other errors`
  );
}

const rows = [...counts.entries()].sort(([a], [b]) => a.localeCompare(b));
const total = (row) => CODES.reduce((sum, c) => sum + row[c], 0);
const out = [
  '### Unused locals and parameters (report only)',
  '',
  `| Folder | ${CODES.join(' | ')} | Total |`,
  `| --- | ${CODES.map(() => '---:').join(' | ')} | ---: |`,
  ...rows.map(
    ([folder, row]) =>
      `| ${folder} | ${CODES.map((c) => row[c]).join(' | ')} | ${total(row)} |`
  ),
  `| **All** | ${CODES.map((c) => rows.reduce((s, [, r]) => s + r[c], 0)).join(' | ')} | ${rows.reduce((s, [, r]) => s + total(r), 0)} |`,
  '',
  ...status.map((text) => `- ${text}`),
  '',
].join('\n');

console.log(out);
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, out);
}
