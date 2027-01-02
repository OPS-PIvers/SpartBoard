import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { importedSpecifiers, parseTypescript } from '@/scripts/parseTypescript';

const root = resolve(__dirname, '..');
const SHARED = 'functions/src/shared';

it('code shared with functions imports only its own folder', () => {
  const files = execFileSync('git', ['ls-files', SHARED], {
    cwd: root,
    encoding: 'utf8',
  })
    .split('\n')
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'));
  expect(files.length).toBeGreaterThan(30);
  const offenders = files.flatMap((file) =>
    importedSpecifiers(
      parseTypescript(file, readFileSync(join(root, file), 'utf8'))
    )
      .filter(
        (spec) =>
          !spec.startsWith('.') ||
          !posix.join(posix.dirname(file), spec).startsWith(`${SHARED}/`)
      )
      .map((spec) => `${file} imports ${spec}`)
  );
  expect(
    offenders,
    'Functions deploy only functions/src, so move what this needs into functions/src/shared too.'
  ).toEqual([]);
});
