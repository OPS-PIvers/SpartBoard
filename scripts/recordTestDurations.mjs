#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = resolve(import.meta.dirname, 'test-durations.json');

export const SUITES = {
  root: { defaultMs: 1200, perFileMs: 1200, heavyMs: 2000 },
  rules: { defaultMs: 5800, perFileMs: 0, heavyMs: 8000 },
};

/** Files much slower than their suite's usual one; the rest share the suite default. */
export function heavyFiles(msByPath, { perFileMs, heavyMs }) {
  return Object.fromEntries(
    Object.entries(msByPath)
      .filter(([, ms]) => ms >= heavyMs)
      .map(([path, ms]) => [path, Math.round((ms + perFileMs) / 100) * 100])
      .sort(([a], [b]) => (a < b ? -1 : 1))
  );
}

/** Per-file milliseconds from one merged Vitest JSON report. */
export function msByPath(report, root) {
  return Object.fromEntries(
    report.testResults.map((file) => [
      relative(root, file.name).split('\\').join('/'),
      file.endTime - file.startTime,
    ])
  );
}

function main() {
  const [suite, reportPath, root = process.cwd()] = process.argv.slice(2);
  if (!SUITES[suite] || !reportPath) {
    console.error(
      'usage: node scripts/recordTestDurations.mjs <root|rules> <merged-report.json> [root dir the report was made in]'
    );
    process.exit(1);
  }
  const report = JSON.parse(readFileSync(reportPath, 'utf-8'));
  const durations = JSON.parse(readFileSync(OUT, 'utf-8'));
  durations[suite] = {
    defaultMs: SUITES[suite].defaultMs,
    files: heavyFiles(msByPath(report, root), SUITES[suite]),
  };
  writeFileSync(OUT, `${JSON.stringify(durations, null, 2)}\n`);
  console.log(
    `${suite}: ${Object.keys(durations[suite].files).length} slow files recorded`
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
