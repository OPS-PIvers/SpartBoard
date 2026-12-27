import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const fs = vi.hoisted(() => ({
  writeFileSync: vi.fn(),
  mkdirSync: vi.fn(),
}));
vi.mock('node:fs', async (original) => ({
  ...(await original<typeof import('node:fs')>()),
  ...fs,
}));
vi.mock('firebase-admin/app', () => ({
  initializeApp: vi.fn(),
  cert: vi.fn(),
  applicationDefault: vi.fn(),
}));
vi.mock('firebase-admin/firestore', () => {
  const query = {
    where: () => query,
    get: async () => ({ empty: false, docs: [] }),
  };
  return { getFirestore: () => ({ collection: () => query }) };
});

async function outputPath(flags: string[]) {
  vi.resetModules();
  vi.stubEnv('FIREBASE_SERVICE_ACCOUNT', '');
  process.argv = [
    'node',
    'x',
    '--project',
    'demo',
    '--teacher-email',
    't',
    ...flags,
  ];
  await import('./inspect-paper-quiz-scores.mjs');
  return fs.writeFileSync.mock.calls.at(-1)?.[0] as string;
}

const argv = process.argv;
afterEach(() => {
  process.argv = argv;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  fs.writeFileSync.mockClear();
});

describe('inspect-paper-quiz-scores output', () => {
  it('defaults to the gitignored scripts/output folder', async () => {
    vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    expect(await outputPath([])).toBe(
      resolve(__dirname, 'output/paper-quiz-scores.json')
    );
  });

  it('keeps an explicit --out', async () => {
    vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    expect(await outputPath(['--out', 'mine.json'])).toBe('mine.json');
  });
});
