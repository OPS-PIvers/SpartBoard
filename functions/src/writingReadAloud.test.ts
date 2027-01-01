import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReadAloudDeps } from './quizReadAloud';
import { synthesizeWritingAudio } from './writingReadAloud';

vi.mock('./usageDistrict', () => ({
  uidUsageDistrict: () => Promise.resolve({}),
}));
vi.mock('./districtUsage', () => ({
  recordDistrictUsage: () => Promise.resolve(),
}));
vi.mock('./firebaseAdmin', () => ({
  apps: [{}],
  firestore: { FieldValue: { increment: (n: number) => n } },
}));

type Doc = Record<string, unknown>;

const NOW = Date.UTC(2026, 11, 31, 15);
const SESSION = 'writing_assignment_sessions/w1';
const POINTER = 'student_assignments/kid/items/w1';
const caller = { uid: 'kid', student: true, classIds: ['c1'] };
const prompt = { sessionId: 'w1', part: { kind: 'question' } };
const source = (stimulusId: string) => ({
  sessionId: 'w1',
  part: { kind: 'stimulus', stimulusId },
});

let docs: Record<string, Doc>;
let written: string[];

const refAt = (path: string): unknown => ({
  path,
  get: () =>
    Promise.resolve({
      exists: docs[path] !== undefined,
      data: () => docs[path],
      get: (field: string) => docs[path]?.[field],
    }),
  set: () => {
    written.push(path);
    return Promise.resolve();
  },
  collection: (name: string) => ({
    doc: (id: string) => refAt(`${path}/${name}/${id}`),
  }),
});

function makeDeps(granted = true) {
  const spoken: string[] = [];
  const deps = {
    db: {
      collection: (name: string) => ({
        doc: (id: string) => refAt(`${name}/${id}`),
      }),
      runTransaction: (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          get: (ref: { get: () => Promise<unknown> }) => ref.get(),
          set: (ref: { path: string }) => written.push(ref.path),
        }),
    },
    statFile: () => Promise.resolve(null),
    saveFile: () => Promise.resolve(),
    synthesize: ({ ssml }: { ssml: string }) => {
      spoken.push(ssml.split(/<[^>]+>/).join(''));
      return Promise.resolve({ audio: Buffer.from('mp3'), timepoints: [] });
    },
    isFeatureGranted: () => Promise.resolve(granted),
    now: () => NOW,
  } as unknown as ReadAloudDeps;
  return { deps, spoken };
}

const pointerWith = (extra: Doc): Doc => ({
  kind: 'writing',
  sessionId: 'w1',
  teacherUid: 't1',
  classId: 'c1',
  ...extra,
});

beforeEach(() => {
  written = [];
  docs = {
    [SESSION]: {
      teacherUid: 't1',
      status: 'active',
      classIds: ['c1'],
      prompt: 'Write about **one** moment.',
      stimuli: [
        { id: 'plain', type: 'text', text: 'The creek flooded.' },
        {
          id: 'kept-silent',
          type: 'text',
          text: 'Read this yourself.',
          passage: { blocks: [] },
        },
        { id: 'scan', type: 'pdf', readAloudText: 'Scanned words.' },
        { id: 'photo', type: 'image' },
      ],
    },
    [POINTER]: pointerWith({ override: { readAloud: true } }),
  };
});

describe('synthesizeWritingAudio', () => {
  it('reads the prompt and sources to a student with the override', async () => {
    const { deps, spoken } = makeDeps();
    const res = await synthesizeWritingAudio(prompt, caller, deps);
    expect(res.chunks).toEqual([res.path]);
    await synthesizeWritingAudio(source('plain'), caller, deps);
    await synthesizeWritingAudio(source('scan'), caller, deps);
    expect(spoken).toEqual([
      'Write about one moment.',
      'The creek flooded.',
      'Scanned words.',
    ]);
  });

  it('writes only usage, nothing a classmate could read on the session', async () => {
    const { deps } = makeDeps();
    await synthesizeWritingAudio(prompt, caller, deps);
    expect(written.length).toBeGreaterThan(0);
    expect(written.every((p) => p.startsWith('ai_usage/'))).toBe(true);
  });

  it('reads all of a prompt longer than one part', async () => {
    const { deps, spoken } = makeDeps();
    docs[SESSION].prompt = `${'Say what happened next. '.repeat(400)}The end.`;
    const res = await synthesizeWritingAudio(prompt, caller, deps);
    expect(res.chunks?.length).toBeGreaterThan(1);
    expect(spoken.at(-1)).toMatch(/The end\.$/);
  });

  it('reads to the whole class when the teacher turned it on', async () => {
    const { deps } = makeDeps();
    delete docs[POINTER];
    docs[SESSION].readAloudAll = true;
    await expect(
      synthesizeWritingAudio(prompt, caller, deps)
    ).resolves.toMatchObject({ mimeType: 'audio/mpeg' });
  });

  it.each([
    ['a source kept out of read aloud', source('kept-silent')],
    ['a picture with no text', source('photo')],
    ['a source from somewhere else', source('nope')],
    ['a quiz-only part', { sessionId: 'w1', part: { kind: 'whole' } }],
  ])('refuses %s', async (_name, data) => {
    const { deps, spoken } = makeDeps();
    await expect(
      synthesizeWritingAudio(data, caller, deps)
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    expect(spoken).toEqual([]);
  });

  it('refuses without the setting, the class, the student role or the feature', async () => {
    const denied = { code: 'permission-denied' };
    const { deps } = makeDeps();
    await expect(
      synthesizeWritingAudio(prompt, { ...caller, student: false }, deps)
    ).rejects.toMatchObject(denied);
    await expect(
      synthesizeWritingAudio(prompt, caller, makeDeps(false).deps)
    ).rejects.toMatchObject(denied);
    docs[POINTER] = pointerWith({
      excluded: true,
      override: { readAloud: true },
    });
    await expect(
      synthesizeWritingAudio(prompt, caller, deps)
    ).rejects.toMatchObject(denied);
    docs[POINTER] = pointerWith({});
    await expect(
      synthesizeWritingAudio(prompt, caller, deps)
    ).rejects.toMatchObject(denied);
    delete docs[POINTER];
    docs[SESSION].readAloudAll = true;
    await expect(
      synthesizeWritingAudio(prompt, { ...caller, classIds: ['c9'] }, deps)
    ).rejects.toMatchObject(denied);
  });

  it.each([
    ['before it opens', { openAt: NOW + 600_000 }, {}],
    ['after it closes', { closeAt: NOW - 600_000 }, {}],
    ['after this student closes', {}, { closeAt: NOW - 600_000 }],
  ])('refuses %s', async (_name, onSession, onPointer) => {
    const { deps, spoken } = makeDeps();
    Object.assign(docs[SESSION], onSession);
    Object.assign(docs[POINTER], onPointer);
    await expect(
      synthesizeWritingAudio(prompt, caller, deps)
    ).rejects.toMatchObject({ code: 'failed-precondition' });
    expect(spoken).toEqual([]);
  });

  it('closes with the class while one student has a later close', async () => {
    const later = NOW + 600_000;
    const { deps, spoken } = makeDeps();
    docs[SESSION].closeAt = later;
    docs[SESSION].studentWindows = {
      closeAt: later,
      classCloseAt: NOW - 600_000,
    };
    await expect(
      synthesizeWritingAudio(prompt, caller, deps)
    ).rejects.toMatchObject({ code: 'failed-precondition' });
    expect(spoken).toEqual([]);
    docs[POINTER].closeAt = later;
    await expect(
      synthesizeWritingAudio(prompt, caller, deps)
    ).resolves.toMatchObject({ mimeType: 'audio/mpeg' });
  });

  it('refuses once the assignment ended or the class is paused', async () => {
    const { deps } = makeDeps();
    docs[SESSION].periodAccess = { c1: { state: 'paused' } };
    await expect(
      synthesizeWritingAudio(prompt, caller, deps)
    ).rejects.toMatchObject({ code: 'failed-precondition' });
    delete docs[SESSION].periodAccess;
    docs[SESSION].status = 'ended';
    await expect(
      synthesizeWritingAudio(prompt, caller, deps)
    ).rejects.toMatchObject({ code: 'failed-precondition' });
  });
});
