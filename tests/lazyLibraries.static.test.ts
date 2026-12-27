import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

const DEV_ONLY = /^(extension|scripts|tests|functions|components\/dev)\//;

const files = execFileSync('git', ['ls-files', '*.ts', '*.tsx'], {
  encoding: 'utf8',
  maxBuffer: 1 << 26,
})
  .split('\n')
  .filter((f) => f && !DEV_ONLY.test(f) && !/\.test\.tsx?$/.test(f));

const staticImporters = (lib: string): string[] => {
  const pattern = new RegExp(
    `^\\s*(?:import|export)\\s+(?!type\\b)(?:[^;]*?\\sfrom\\s+)?['"]${lib}['"]`,
    'm'
  );
  return files.filter((f) => pattern.test(readFileSync(f, 'utf8')));
};

describe('large libraries load only when used', () => {
  it.each(['html-to-image', '@imgly/background-removal'])(
    '%s is only imported on demand',
    (lib) => {
      expect(staticImporters(lib)).toEqual([]);
    }
  );
});
