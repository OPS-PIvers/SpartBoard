import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Lib from './lib.mjs';

const state = vi.hoisted(() => ({
  previous: null as unknown,
  written: null as unknown,
}));
vi.mock('node:child_process', async (original) => ({
  ...(await original<typeof import('node:child_process')>()),
  execFileSync: () => 'token',
}));
vi.mock('./lib.mjs', async (original) => {
  const lib = await original<typeof Lib>();
  const words = (word: string) => ({
    languages: { es: { words: [{ word, refs: {} }] } },
  });
  return {
    ...lib,
    readJson: (p: string) =>
      p === lib.VOICE_REFS_PATH
        ? state.previous
        : words(p.endsWith('words.heldout.json') ? 'held' : 'main'),
    writeJson: (_p: string, value: unknown) => {
      state.written = structuredClone(value);
    },
    createModelSession: async () => ({ run: async () => [] }),
    importTs: async (p: string) =>
      p.endsWith('voiceRefs.ts')
        ? {
            createVoiceReader: () => ({ read: async () => [] }),
            voiceReference: () => null,
          }
        : {
            PRONUNCIATION_MODEL: { md5Prefix: 'model' },
            PRONUNCIATION_VOICES: { es: [] },
            voiceDialect: () => 'x',
          },
  };
});

const stored = (model: string) => ({
  model,
  espeak: { es: { main: 'm', held: 'h', gone: 'g' } },
  readings: { es: { main: {}, held: {}, gone: {} } },
  refs: { es: { main: [], held: [], gone: [] } },
});

async function run(flags: string[], model = 'model') {
  vi.resetModules();
  state.previous = stored(model);
  state.written = null;
  process.argv = ['node', 'x', ...flags];
  await import('./voice-refs.mjs');
  return state.written as ReturnType<typeof stored>;
}

const argv = process.argv;
afterEach(() => {
  process.argv = argv;
  vi.restoreAllMocks();
});

describe('voice-refs.mjs --set', () => {
  it.each([
    [['--set', 'heldout']],
    [['--set', 'main']],
    [['--set', 'main', '--fresh']],
  ])('keeps the other set with %j', async (flags) => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const out = await run(flags);
    for (const part of [out.espeak, out.readings, out.refs])
      expect(Object.keys(part.es).sort()).toEqual(['held', 'main']);
  });

  it('refuses a one-set run after the model changes', async () => {
    await expect(run(['--set', 'heldout'], 'old')).rejects.toThrow(
      /without --set/
    );
    expect(state.written).toBeNull();
  });
});
