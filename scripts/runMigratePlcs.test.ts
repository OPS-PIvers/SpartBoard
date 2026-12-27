import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  resolve(__dirname, '../functions/scripts/run-migrate-plcs.cjs'),
  'utf8'
).replace(/^#!.*\n/, '');

async function run(flags: string[]) {
  const calls: string[] = [];
  let done: () => void = () => undefined;
  const exited = new Promise<void>((r) => {
    done = r;
  });
  const fakeRequire = (id: string) => {
    if (id === 'firebase-admin/app') return { initializeApp: () => undefined };
    if (id === 'firebase-admin/firestore')
      return {
        FieldValue: { serverTimestamp: () => null },
        getFirestore: () => ({
          collection: () => ({
            get: async () => {
              calls.push('dry');
              return { forEach: () => undefined };
            },
          }),
        }),
      };
    if (id === '../lib/migratePlcs')
      return {
        runMigratePlcs: async () => {
          calls.push('commit');
          return {};
        },
      };
    throw new Error(`Unexpected require ${id}`);
  };
  const fakeProcess = {
    argv: ['node', 'run-migrate-plcs.cjs', ...flags],
    env: {},
    exit: () => done(),
  };
  new Function('require', 'process', 'console', source)(
    fakeRequire,
    fakeProcess,
    { log: () => undefined, error: () => undefined }
  );
  await exited;
  return calls;
}

describe('run-migrate-plcs', () => {
  it.each([
    [[], ['dry']],
    [['--dry-run'], ['dry']],
    [['--commit'], ['commit']],
    [['--dry-run', '--commit'], ['dry']],
    [['--commit', '--dry-run'], ['dry']],
  ])('runs %j as %j', async (flags, expected) => {
    expect(await run(flags)).toEqual(expected);
  });
});
