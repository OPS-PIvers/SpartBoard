#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import {
  CORPUS_SETS,
  VOICE_REFS_PATH,
  corpusSet,
  createModelSession,
  espeakKey,
  importTs,
  readJson,
  writeJson,
} from './lib.mjs';

const { values: args } = parseArgs({
  options: {
    project: { type: 'string', default: 'spartboard-dev' },
    set: { type: 'string', multiple: true },
    fresh: { type: 'boolean', default: false },
  },
});

const [voiceRefs, voices] = await Promise.all([
  importTs('functions/src/pronunciation/voiceRefs.ts'),
  importTs('functions/src/pronunciation/voices.ts'),
]);
const { PRONUNCIATION_MODEL, PRONUNCIATION_VOICES, voiceDialect } = voices;

function accessToken() {
  try {
    return execFileSync(
      'gcloud',
      ['auth', 'application-default', 'print-access-token'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
    ).trim();
  } catch {
    console.warn(
      'No application-default credentials; sending TTS requests without a token.'
    );
    return null;
  }
}
const token = accessToken();

async function synthesize(voice, word) {
  const res = await fetch(
    'https://texttospeech.googleapis.com/v1/text:synthesize',
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-goog-user-project': args.project,
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        input: { text: word },
        voice: { languageCode: voices.voiceLanguageCode(voice), name: voice },
        audioConfig: { audioEncoding: 'LINEAR16', sampleRateHertz: 16000 },
      }),
    }
  );
  if (res.status === 400 || res.status === 404) {
    console.warn(`  ${voice} can't say ${word} (HTTP ${res.status})`);
    return null;
  }
  if (!res.ok)
    throw new Error(
      `TTS ${voice} ${word}: HTTP ${res.status} ${await res.text()}`
    );
  const { audioContent } = await res.json();
  return audioContent ? Buffer.from(audioContent, 'base64') : null;
}

const model = await createModelSession(PRONUNCIATION_MODEL);
let modelQueue = Promise.resolve();
const reader = voiceRefs.createVoiceReader({
  synthesize,
  runModel(input) {
    const job = modelQueue.then(() => model.run(input));
    modelQueue = job.catch(() => undefined);
    return job;
  },
});

const stored = readJson(VOICE_REFS_PATH, null);
const sameModel = stored?.model === PRONUNCIATION_MODEL.md5Prefix;
const sets = args.set ?? CORPUS_SETS;
const partial = CORPUS_SETS.some((name) => !sets.includes(name));
if (partial && stored && !sameModel)
  throw new Error(
    'The model changed since voice-refs.json was written. Run without --set.'
  );
const reuse = !args.fresh && sameModel ? stored.readings : {};
const out = {
  version: 1,
  note: 'Voiced-example references for the corpus words (S11a pipeline), written by voice-refs.mjs. Regenerate when the voices, the model or the espeak references change.',
  model: PRONUNCIATION_MODEL.md5Prefix,
  voices: PRONUNCIATION_VOICES,
  espeak: {},
  readings: {},
  refs: {},
};

if (stored && sameModel) {
  for (const setName of CORPUS_SETS) {
    const words = readJson(corpusSet(setName).wordsPath);
    for (const [language, spec] of Object.entries(words.languages)) {
      for (const { word } of spec.words) {
        for (const part of ['espeak', 'readings', 'refs']) {
          const value = stored[part]?.[language]?.[word];
          if (value !== undefined) (out[part][language] ??= {})[word] = value;
        }
      }
    }
  }
}

for (const setName of sets) {
  const words = readJson(corpusSet(setName).wordsPath);
  for (const [language, spec] of Object.entries(words.languages)) {
    for (const [i, entry] of spec.words.entries()) {
      const bases = Object.entries(entry.refs ?? {})
        .filter(([, r]) => r.tokens)
        .map(([dialect, r]) => ({
          dialect,
          tokens: r.tokens,
          stress: r.stress,
        }));
      const list = PRONUNCIATION_VOICES[language].filter((voice) =>
        bases.some((r) => r.dialect === voiceDialect(voice))
      );
      const text = entry.word.normalize('NFC');
      const readings = Object.fromEntries(
        await Promise.all(
          list.map(async (voice) => {
            const known = reuse[language]?.[entry.word]?.[voice];
            return [
              voice,
              known?.length ? known : await reader.read(voice, text),
            ];
          })
        )
      );
      const seen = new Set(bases.map((r) => r.tokens.join(' ')));
      const refs = [];
      for (const voice of list) {
        const base = bases.find((r) => r.dialect === voiceDialect(voice));
        const ref = base && voiceRefs.voiceReference(base, readings[voice]);
        if (!ref || seen.has(ref.tokens.join(' '))) continue;
        seen.add(ref.tokens.join(' '));
        refs.push(ref);
      }
      (out.espeak[language] ??= {})[entry.word] = espeakKey(entry);
      (out.readings[language] ??= {})[entry.word] = readings;
      (out.refs[language] ??= {})[entry.word] = refs;
      if ((i + 1) % 10 === 0) {
        console.log(`  ${setName} ${language} ${i + 1}/${spec.words.length}`);
        writeJson(VOICE_REFS_PATH, out);
      }
    }
  }
}
writeJson(VOICE_REFS_PATH, out);
console.log(`Wrote ${VOICE_REFS_PATH}.`);
