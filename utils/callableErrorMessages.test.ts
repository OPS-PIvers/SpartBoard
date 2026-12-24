import path from 'path';
import type { Plugin } from 'vite';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { getFunctions } from 'firebase/functions';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { firebaseModuleGuards } from '../scripts/moduleGuardPlugin';
import {
  FunctionsError,
  httpsCallable,
  httpsCallableFromURL,
} from './callableErrorMessages';

const reply = (status: number, body: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status })))
  );

const refusal = {
  error: {
    status: 'FAILED_PRECONDITION',
    message: 'Your score was 67%. 80% is needed.',
    details: { reason: 'pass-score' },
  },
};

let app: FirebaseApp;

beforeEach(() => {
  app = initializeApp({ projectId: 'demo', apiKey: 'k' }, 'callable-errors');
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await deleteApp(app);
});

const failure = async (run: () => Promise<unknown>): Promise<unknown> => {
  try {
    await run();
  } catch (err) {
    return err;
  }
  throw new Error('expected a refusal');
};

describe('callable error messages, through the real Functions SDK', () => {
  it('are exactly what the server wrote', async () => {
    reply(400, refusal);
    const err = await failure(() =>
      httpsCallable(getFunctions(app), 'finishV1')({})
    );
    expect(err).toBeInstanceOf(FunctionsError);
    expect(err).toMatchObject({
      message: 'Your score was 67%. 80% is needed.',
      code: 'functions/failed-precondition',
      details: { reason: 'pass-score' },
    });
  });

  it('are the same for a callable built from a URL', async () => {
    reply(400, refusal);
    const err = await failure(() =>
      httpsCallableFromURL(getFunctions(app), 'https://example.test/x')({})
    );
    expect(err).toMatchObject({
      message: 'Your score was 67%. 80% is needed.',
    });
  });

  it('carry no status when the network drops', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch')))
    );
    const err = await failure(() =>
      httpsCallable(getFunctions(app), 'finishV1')({})
    );
    expect(err).toMatchObject({
      message: 'internal',
      code: 'functions/internal',
    });
  });

  it('leave a successful call alone', async () => {
    reply(200, { result: { ok: true } });
    await expect(
      httpsCallable(getFunctions(app), 'finishV1')({})
    ).resolves.toEqual({ data: { ok: true } });
  });
});

describe('the build sends every firebase/functions import through them', () => {
  const root = path.resolve('/repo');
  const guard = path.resolve(root, 'utils/callableErrorMessages.ts');
  const resolveFrom = (importer: string) =>
    firebaseModuleGuards(root)
      .map((plugin: Plugin) =>
        (
          plugin.resolveId as unknown as (
            id: string,
            importer: string
          ) => string | null
        )('firebase/functions', importer)
      )
      .find((hit) => hit !== null);

  it('from app code', () => {
    expect(resolveFrom('/repo/hooks/useCourses.ts')).toBe(guard);
  });

  it('but not from the wrapper itself or a package', () => {
    expect(resolveFrom(guard)).toBeUndefined();
    expect(
      resolveFrom('/repo/node_modules/firebase/compat/index.js')
    ).toBeUndefined();
  });
});
