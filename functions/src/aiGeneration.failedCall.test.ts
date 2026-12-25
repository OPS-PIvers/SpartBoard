import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
}));

vi.mock('./firebaseAdmin', () => {
  const ref = (path: string) => ({
    id: path.split('/')[1],
    path,
    get: () => Promise.resolve(snap(path)),
  });
  const snap = (path: string) => ({
    exists: h.docs.has(path),
    data: () => h.docs.get(path),
  });
  const db = {
    collection: (c: string) => ({ doc: (d: string) => ref(`${c}/${d}`) }),
    runTransaction: (fn: (tx: unknown) => Promise<void>) =>
      fn({
        get: (r: { path: string }) => Promise.resolve(snap(r.path)),
        set: (r: { path: string }, d: Record<string, unknown>) =>
          h.docs.set(r.path, { ...h.docs.get(r.path), ...d }),
      }),
  };
  return {
    apps: [{ name: '[DEFAULT]' }],
    initializeApp: vi.fn(),
    firestore: Object.assign(() => db, {
      FieldValue: { serverTimestamp: () => 'ts', increment: (n: number) => n },
      Timestamp: { fromMillis: (ms: number) => ms },
    }),
  };
});
vi.mock('firebase-functions/v2', () => ({ setGlobalOptions: vi.fn() }));
vi.mock('firebase-functions/v2/https', () => {
  class HttpsError extends Error {
    code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  }
  return { HttpsError, onCall: (_o: unknown, handler: unknown) => handler };
});
vi.mock('firebase-functions/params', () => ({
  defineSecret: (name: string) => ({ value: () => `mock-${name}`, name }),
}));
vi.mock('./classlinkShared', () => ({
  ALLOWED_ORIGINS: [],
  normalizeEmailDomain: () => '@orono.k12.mn.us',
  resolveOrgIdForDomain: () => Promise.resolve('orono'),
}));
vi.mock('./districtStaff', () => ({
  isDistrictStaffToken: () => Promise.resolve(true),
}));
const generateAi = vi.hoisted(() => vi.fn<() => Promise<unknown>>());
vi.mock('./aiRouter', async (original) => ({
  ...(await original<typeof import('./aiRouter')>()),
  generateAi,
}));

import {
  draftGuidedLearningStepTextV1,
  generateGuidedLearning,
  generateVideoActivity,
  generateWithAI,
  transcribeVideoWithGemini,
} from './aiGeneration';
import { __resetAiCallerGateCache } from './aiCallerGate';

type Handler = (req: { auth?: unknown; data: unknown }) => Promise<unknown>;

const teacher = {
  uid: 't1',
  token: {
    email: 'teacher@orono.k12.mn.us',
    email_verified: true,
    firebase: { sign_in_provider: 'google.com' },
  },
};
const image = { base64: 'AAAA', mimeType: 'image/png' };
const video = {
  url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  typeCounts: { MC: 2 },
};
const calls: [string, unknown, unknown, string][] = [
  [
    'generateWithAI',
    generateWithAI,
    { type: 'flashcards', prompt: 'Cells', count: 3 },
    'flashcards-ai',
  ],
  ['generateVideoActivity', generateVideoActivity, video, 'video-activity-ai'],
  [
    'transcribeVideoWithGemini',
    transcribeVideoWithGemini,
    video,
    'video-activity-audio-transcription',
  ],
  [
    'generateGuidedLearning',
    generateGuidedLearning,
    { images: [image] },
    'guided-learning-ai',
  ],
  [
    'draftGuidedLearningStepTextV1',
    draftGuidedLearningStepTextV1,
    {
      steps: [
        {
          imageBase64: 'AAAA',
          mimeType: 'image/png',
          anchorLabel: 'Save',
          accessibleName: 'Save',
          action: 'click',
        },
      ],
    },
    'guided-learning-ai',
  ],
];

const run = (call: unknown, data: unknown) =>
  (call as Handler)({ auth: teacher, data });

const counts = () =>
  [...h.docs]
    .filter(([path]) => path.startsWith('ai_usage/'))
    .map(([, d]) => d.count);

const allow = (featureId: string, dailyLimit = 3) =>
  h.docs.set(`global_permissions/${featureId}`, {
    enabled: true,
    accessLevel: 'public',
    config: { dailyLimit },
  });

beforeEach(() => {
  __resetAiCallerGateCache();
  h.docs.clear();
  allow('gemini-functions', 20);
  generateAi.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('a daily use is given back when the model never answers', () => {
  it.each(calls)('%s', async (_name, call, data, featureId) => {
    allow(featureId);
    generateAi.mockRejectedValue(new Error('no credentials'));
    await expect(run(call, data)).rejects.toMatchObject({ code: 'internal' });
    expect(generateAi).toHaveBeenCalledTimes(1);
    expect(counts()).toEqual([0, 0]);
  });
});

describe('what the teacher reads when AI cannot help', () => {
  it.each(calls)(
    '%s keeps the model and its error out of the message',
    async (_name, call, data, featureId) => {
      allow(featureId);
      generateAi.mockRejectedValue(
        new Error('gemini-3.5-flash-lite: Could not load the credentials')
      );
      const err = await run(call, data).catch((e: unknown) => e);
      expect(String(err)).toMatch(/AI couldn't .*Try again/);
      expect(String(err)).not.toMatch(/gemini|credentials|failed:/i);
      expect(vi.mocked(console.error).mock.calls.flat().join(' ')).toContain(
        'Could not load the credentials'
      );
    }
  );

  it.each(calls)(
    '%s names the feature, not its id, at the daily limit',
    async (_name, call, data, featureId) => {
      allow(featureId, 0);
      const err = await run(call, data).catch((e: unknown) => e);
      expect(err).toMatchObject({ code: 'resource-exhausted' });
      expect(String(err)).toMatch(
        / AI limit reached \(0 per day\)\. Try again tomorrow\.$/
      );
      expect(String(err)).not.toContain(featureId);
      expect(generateAi).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['quiz', 'quiz', "AI couldn't make any questions."],
    ['flashcards', 'flashcards-ai', "AI couldn't make any cards."],
  ])(
    'says in plain words when a %s comes back empty',
    async (type, featureId, message) => {
      allow(featureId);
      generateAi.mockResolvedValue({ text: '{"questions":[],"cards":[]}' });
      await expect(
        run(generateWithAI, { type, prompt: 'Cells', count: 3 })
      ).rejects.toMatchObject({
        message: `${message} Try again in a few minutes.`,
      });
    }
  );

  it.each([
    ['webcam-ai', 'Only administrators can use Camera text recognition.'],
    ['gemini-functions', 'Only administrators can use AI.'],
    ['not-a-feature', 'Only administrators can use this AI feature.'],
  ])('names %s when only administrators can use it', async (id, message) => {
    const { aiAccessMessages } = await import('./aiMessages');
    expect(aiAccessMessages(id).adminOnly).toBe(message);
  });

  it('says when AI is not part of the district package', async () => {
    allow('flashcards-ai');
    const { AiNotInPackageError } = await import('./aiRouter');
    generateAi.mockRejectedValue(new AiNotInPackageError());
    await expect(run(calls[0][1], calls[0][2])).rejects.toMatchObject({
      code: 'permission-denied',
      message: "AI isn't part of your district's SpartBoard package.",
    });
  });
});

describe('a daily use is spent when the model answers', () => {
  it.each(calls)(
    '%s with an unusable reply is given back only for Guided Learning',
    async (_name, call, data, featureId) => {
      allow(featureId);
      generateAi.mockResolvedValue({ text: 'not json' });
      await expect(run(call, data)).rejects.toBeTruthy();
      expect(counts()).toEqual(
        featureId === 'guided-learning-ai' ? [0, 0] : [1, 1]
      );
    }
  );
});
