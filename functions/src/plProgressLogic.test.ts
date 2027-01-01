import { describe, expect, it } from 'vitest';
import {
  MAX_UPLOAD_BYTES,
  readUpload,
  assignmentReaches,
  certificateCode,
  CODE_LENGTH,
  checkInEvent,
  attemptNumber,
  completePart,
  completionDocs,
  currentCycle,
  cycleOf,
  readRepeat,
  renewsAt,
  failedAttempt,
  grantAttempt,
  isStuck,
  eventCode,
  eventStage,
  readEventCodes,
  moduleScore,
  readModuleInfo,
  responseSubmitted,
  staleResponse,
  sessionVariant,
  readAssignment,
  readModule,
  readProgress,
  type PlModule,
} from './plProgressLogic';

const req = (kind: string, minPercent = 0) => ({ kind, minPercent });
const module: PlModule = {
  status: 'published',
  catalog: true,
  version: 2,
  parts: [
    { id: 'read', kind: 'link', itemId: '', requirement: req('view') },
    { id: 'think', kind: 'reflection', itemId: '', requirement: req('none') },
    { id: 'quiz', kind: 'quiz', itemId: 'q1', requirement: req('score', 80) },
  ],
};
const input = (partId: string, text = '') => ({
  moduleId: 'm1',
  partId,
  text,
  assignmentId: null,
});

describe('completePart', () => {
  it('records a viewed link and starts the module', () => {
    const next = completePart(module, null, input('read'), 100);
    expect(next).toEqual({
      moduleId: 'm1',
      moduleVersion: 2,
      assignmentId: null,
      state: 'in-progress',
      parts: { read: { at: 100 } },
      startedAt: 100,
      updatedAt: 100,
      completedAt: null,
    });
  });

  it('keeps a Part behind an unmet requirement locked', () => {
    expect(completePart(module, null, input('think', 'Notes'), 100)).toBe(
      'locked'
    );
  });

  it('needs reflection text and keeps it', () => {
    const started = completePart(module, null, input('read'), 100);
    if (typeof started === 'string') throw new Error(started);
    expect(completePart(module, started, input('think', '   '), 200)).toBe(
      'text-required'
    );
    const next = completePart(module, started, input('think', ' Notes '), 200);
    expect(next).toMatchObject({
      parts: { read: { at: 100 }, think: { at: 200, text: 'Notes' } },
      startedAt: 100,
    });
  });

  it('needs a 1 to 5 rating for every statement and keeps only those', () => {
    const feedback = readModule({
      status: 'published',
      version: 1,
      parts: [
        {
          id: 'fb',
          kind: 'feedback',
          statements: [
            { id: 's1', text: 'Useful' },
            { id: 's2', text: 'Well paced' },
            { id: 's3', text: '  ' },
          ],
          requirement: { kind: 'submit' },
        },
      ],
    });
    if (!feedback) throw new Error('no module');
    const rate = (ratings: unknown) =>
      completePart(feedback, null, { ...input('fb'), ratings }, 5);
    for (const bad of [
      undefined,
      null,
      'x',
      { s1: 5 },
      { s1: 5, s2: 6 },
      { s1: 5, s2: 0 },
      { s1: 5, s2: 2.5 },
      { s1: 5, s2: '4' },
    ]) {
      expect(rate(bad)).toBe('ratings-required');
    }
    const next = rate({ s1: 5, s2: 2, other: 3 });
    expect(next).toMatchObject({
      state: 'completed',
      parts: { fb: { at: 5, ratings: { s1: 5, s2: 2 } } },
    });
    if (typeof next === 'string') throw new Error(next);
    expect(next.parts.fb.ratings).toEqual({ s1: 5, s2: 2 });
    expect(readProgress(next)?.parts).toEqual(next.parts);
  });

  it('refuses unknown kinds, drafts and unknown Parts', () => {
    const later: PlModule = {
      ...module,
      parts: [
        { id: 'up', kind: 'essay', itemId: '', requirement: req('submit') },
      ],
    };
    expect(completePart(later, null, input('up'), 1)).toBe('not-self-serve');
    expect(
      completePart({ ...module, status: 'draft' }, null, input('read'), 1)
    ).toBe('not-available');
    expect(completePart(module, null, input('gone'), 1)).toBe('not-found');
  });

  it('needs a file for an Upload Part and finishes the module with it', () => {
    const upload: PlModule = {
      ...module,
      parts: [
        { id: 'up', kind: 'upload', itemId: '', requirement: req('submit') },
      ],
    };
    const file = { id: '1AbCdEfGhIjKlMnOpQrSt', name: 'cert.pdf', size: 10 };
    expect(completePart(upload, null, input('up'), 1)).toBe('file-required');
    const next = completePart(upload, null, { ...input('up'), file }, 2);
    expect(next).toMatchObject({
      state: 'completed',
      parts: { up: { at: 2, file } },
    });
    expect(readProgress(next)?.parts.up.file).toEqual(file);
  });

  it('accepts only a Drive file with a bounded name and size', () => {
    const file = { id: '1AbCdEfGhIjKlMnOpQrSt', name: 'cert.pdf', size: 10 };
    expect(readUpload({ ...file, url: 'https://evil.example' })).toEqual(file);
    expect(readUpload({ ...file, name: 'a'.repeat(500) })?.name).toHaveLength(
      200
    );
    for (const bad of [
      null,
      { ...file, id: 'https://evil.example/x' },
      { ...file, id: 'short' },
      { ...file, id: 'a'.repeat(129) },
      { ...file, name: '  ' },
      { ...file, size: 0 },
      { ...file, size: -1 },
      { ...file, size: 1.5 },
      { ...file, size: MAX_UPLOAD_BYTES + 1 },
      { ...file, size: '10' },
    ]) {
      expect(readUpload(bad)).toBeNull();
    }
  });

  it('checks an activity Part against the learner response', () => {
    const quizFirst: PlModule = { ...module, parts: [module.parts[2]] };
    const go = (result: { submitted: boolean; pct: number | null } | null) =>
      completePart(quizFirst, null, input('quiz'), 7, result);
    expect(go(null)).toBe('not-submitted');
    expect(go({ submitted: false, pct: null })).toBe('not-submitted');
    expect(go({ submitted: true, pct: null })).toBe('score-pending');
    expect(go({ submitted: true, pct: 79 })).toBe('score-low');
    expect(go({ submitted: true, pct: 80 })).toMatchObject({
      state: 'completed',
      parts: { quiz: { at: 7, score: 80 } },
    });
  });

  it('needs only a submission for a submit requirement', () => {
    const video: PlModule = {
      ...module,
      parts: [
        {
          id: 'v',
          kind: 'video-activity',
          itemId: 'v1',
          requirement: req('submit'),
        },
      ],
    };
    expect(completePart(video, null, input('v'), 3, null)).toBe(
      'not-submitted'
    );
    expect(
      completePart(video, null, input('v'), 3, { submitted: true, pct: null })
    ).toMatchObject({ parts: { v: { at: 3 } } });
  });

  it('opens an activity Part with no requirement without a check', () => {
    const open: PlModule = {
      ...module,
      parts: [
        { id: 'q', kind: 'quiz', itemId: 'q1', requirement: req('view') },
      ],
    };
    expect(completePart(open, null, input('q'), 4)).toMatchObject({
      parts: { q: { at: 4 } },
    });
  });

  it('completes the module once every Part is done', () => {
    const short: PlModule = { ...module, parts: module.parts.slice(0, 2) };
    const a = completePart(short, null, input('read'), 1);
    if (typeof a === 'string') throw new Error(a);
    const b = completePart(short, a, input('think', 'Done'), 5);
    expect(b).toMatchObject({ state: 'completed', completedAt: 5 });
    if (typeof b === 'string') throw new Error(b);
    expect(completePart(short, b, input('read'), 9)).toBe('already-completed');
  });
});

describe('assignmentReaches', () => {
  const me = {
    email: 'pat@orono.k12.mn.us',
    positionId: 'para',
    buildingIds: ['middle'],
  };
  const base = { moduleId: 'm1', positionIds: [], buildingIds: [], emails: [] };

  it('reaches people by name, position and building', () => {
    expect(assignmentReaches({ ...base, emails: [me.email] }, me)).toBe(true);
    expect(assignmentReaches({ ...base, positionIds: ['para'] }, me)).toBe(
      true
    );
    expect(assignmentReaches({ ...base, buildingIds: ['middle'] }, me)).toBe(
      true
    );
    expect(
      assignmentReaches(
        { ...base, positionIds: ['para'], buildingIds: ['high'] },
        me
      )
    ).toBe(false);
    expect(assignmentReaches({ ...base, positionIds: ['teacher'] }, me)).toBe(
      false
    );
  });

  it('reaches nobody when it names no one', () => {
    expect(assignmentReaches(base, me)).toBe(false);
  });
});

describe('readers', () => {
  it('drop malformed data', () => {
    expect(readModule(null)).toBeNull();
    expect(
      readModule({ parts: [{ id: 1 }, { id: 'a', kind: 'link' }] })
    ).toEqual({
      status: 'draft',
      catalog: false,
      version: 1,
      parts: [{ id: 'a', kind: 'link', itemId: '', requirement: req('none') }],
    });
    expect(readAssignment({ positionIds: [] })).toBeNull();
    expect(
      readAssignment({ moduleId: 'm', emails: ['A@orono.k12.mn.us', 3] })
    ).toEqual({
      moduleId: 'm',
      positionIds: [],
      buildingIds: [],
      emails: ['a@orono.k12.mn.us'],
    });
    expect(
      readProgress({
        moduleId: 'm',
        parts: { a: { at: 'x' }, b: { at: 2, score: 90 } },
      })
    ).toMatchObject({
      parts: { b: { at: 2, score: 90 } },
      state: 'in-progress',
    });
  });
});

describe('unscored activity kinds', () => {
  it('read each kind’s own submitted field', () => {
    expect(responseSubmitted('guided-learning', { completedAt: 9 })).toBe(true);
    expect(responseSubmitted('guided-learning', { completedAt: null })).toBe(
      false
    );
    expect(responseSubmitted('mini-app', { submittedAt: 3 })).toBe(true);
    expect(responseSubmitted('flashcards', { lastActiveAt: 3 })).toBe(false);
    expect(responseSubmitted('flashcards', null)).toBe(false);
  });

  it('opens Flashcards as a Check only when the Part needs a submission', () => {
    const part = (kind: string) => ({
      id: 'f',
      kind: 'flashcards',
      itemId: 'f1',
      requirement: req(kind),
    });
    expect(sessionVariant(part('submit'))).toBe('check');
    expect(sessionVariant(part('view'))).toBe('study');
    expect(sessionVariant({ ...part('submit'), kind: 'mini-app' })).toBe('');
  });

  it('finishes a Guided Learning Part once it is submitted', () => {
    const gl: PlModule = {
      ...module,
      parts: [
        {
          id: 'g',
          kind: 'guided-learning',
          itemId: 'g1',
          requirement: req('submit'),
        },
      ],
    };
    expect(completePart(gl, null, input('g'), 2, null)).toBe('not-submitted');
    expect(
      completePart(gl, null, input('g'), 2, { submitted: true, pct: null })
    ).toMatchObject({ state: 'completed', parts: { g: { at: 2 } } });
  });
});

describe('completion record and certificate', () => {
  const info = readModuleInfo({
    title: 'Mandated reporter',
    hours: 1.5,
    category: 'mandatory',
    topics: ['reporting', 3],
    objective: 'Know when to report.',
    ownerName: 'Pat Author',
    parts: [],
  });
  const person = {
    email: 't@orono.k12.mn.us',
    uid: 'u1',
    name: 'Tess Teacher',
  };
  const run = (partIds: string[]) => {
    let p: ReturnType<typeof completePart> | null = null;
    const results: Record<string, { submitted: boolean; pct: number | null }> =
      { quiz: { submitted: true, pct: 90 } };
    for (const [i, id] of partIds.entries()) {
      const prior = p && typeof p !== 'string' ? p : null;
      p = completePart(
        module,
        prior,
        input(id, id === 'think' ? 'Thoughts' : ''),
        100 + i,
        results[id] ?? null
      );
    }
    if (!p || typeof p === 'string') throw new Error(String(p));
    return p;
  };

  it('writes nothing while a Part is open', () => {
    expect(
      completionDocs(info, run(['read', 'think']), person, 'X')
    ).toBeNull();
  });

  it('snapshots the module at completion, once', () => {
    const progress = run(['read', 'think', 'quiz']);
    const docs = completionDocs(info, progress, person, 'ABCDEFGHJKMN');
    expect(docs?.record).toMatchObject({
      email: person.email,
      participant: 'Tess Teacher',
      title: 'Mandated reporter',
      provider: 'Orono Public Schools',
      hours: 1.5,
      category: 'mandatory',
      topics: ['reporting'],
      objective: 'Know when to report.',
      sponsor: 'Pat Author',
      moduleId: 'm1',
      moduleVersion: 2,
      completedAt: 102,
      score: 90,
      certificateCode: 'ABCDEFGHJKMN',
    });
    expect(Object.keys(docs?.certificate ?? {}).sort()).toEqual(
      [
        'category',
        'code',
        'completedAt',
        'hours',
        'objective',
        'participant',
        'provider',
        'sponsor',
        'title',
        'topics',
      ].sort()
    );
    expect(completePart(module, progress, input('quiz'), 200)).toBe(
      'already-completed'
    );
  });

  it('makes a code of 12 unambiguous characters', () => {
    const code = certificateCode(
      Uint8Array.from({ length: CODE_LENGTH }, (_, i) => i * 37)
    );
    expect(code).toMatch(/^[2-9A-HJKMNP-TV-Z]{12}$/);
    expect(CODE_LENGTH).toBeGreaterThanOrEqual(10);
    expect(() => certificateCode(new Uint8Array(4))).toThrow();
  });

  it('scores a module by the mean of its scored Parts', () => {
    const p = run(['read', 'think', 'quiz']);
    expect(moduleScore(p)).toBe(90);
    expect(moduleScore({ ...p, parts: { a: { at: 1 } } })).toBeNull();
  });
});

describe('Event Parts', () => {
  const withEvent: PlModule = {
    ...module,
    parts: [
      ...module.parts,
      { id: 'pd', kind: 'event', itemId: '', requirement: req('submit') },
    ],
  };
  const codes = { checkIn: 'ABC234', checkOut: 'XYZ789' };

  it('reads the typed code as check-in, check-out or neither', () => {
    expect(eventStage(codes, ' abc-234 ')).toBe('in');
    expect(eventStage(codes, 'XYZ789')).toBe('out');
    expect(eventStage(codes, 'XYZ78')).toBe(null);
    expect(eventStage(null, 'ABC234')).toBe(null);
    expect(readEventCodes({ pd: codes }, 'pd')).toEqual(codes);
    expect(readEventCodes({ pd: { checkIn: 'A' } }, 'pd')).toBe(null);
    expect(eventCode(new Uint8Array(6))).toBe('222222');
  });

  it('needs the check-in before the check-out, and is never locked', () => {
    expect(completePart(withEvent, null, input('pd'), 100)).toBe(
      'not-checked-in'
    );
    const inside = checkInEvent(withEvent, null, input('pd'), 100);
    if (typeof inside === 'string') throw new Error(inside);
    expect(inside).toMatchObject({
      state: 'in-progress',
      parts: {},
      checkedIn: { pd: 100 },
    });
    expect(readProgress(inside)).toEqual(inside);
    const out = completePart(withEvent, inside, input('pd'), 200);
    if (typeof out === 'string') throw new Error(out);
    expect(out.parts.pd).toEqual({ at: 200 });
    expect(out.checkedIn).toEqual({ pd: 100 });
    expect(checkInEvent(withEvent, null, input('read'), 1)).toBe(
      'not-self-serve'
    );
  });
});

describe('attempt caps', () => {
  const HOUR = 3600_000;
  const capped: PlModule = {
    ...module,
    parts: module.parts.map((p) =>
      p.id === 'quiz'
        ? {
            ...p,
            requirement: { ...p.requirement, maxAttempts: 2, waitHours: 24 },
          }
        : p
    ),
  };
  const quiz = capped.parts[2];
  const started = completePart(capped, null, input('read'), 100);
  if (typeof started === 'string') throw new Error(started);
  const low = (attempt: number | null, submittedAt: number) => ({
    submitted: true,
    pct: 50,
    attempt,
    submittedAt,
  });

  it('records a missed score so the cap and the wait can count it', () => {
    expect(completePart(capped, started, input('quiz'), 200, low(1, 150))).toBe(
      'score-low'
    );
    const after = failedAttempt(
      started,
      input('quiz'),
      capped,
      low(1, 150),
      200
    );
    expect(after.attempts).toEqual({
      quiz: { used: 1, failedAt: 150, extra: 0 },
    });
    expect(after.parts).toEqual(started.parts);
    expect(isStuck(quiz, after)).toBe(false);
  });

  it('refuses an attempt that comes before the wait is over', () => {
    const after = failedAttempt(
      started,
      input('quiz'),
      capped,
      low(1, 150),
      200
    );
    const early = {
      submitted: true,
      pct: 90,
      attempt: 2,
      submittedAt: 150 + HOUR,
    };
    expect(completePart(capped, after, input('quiz'), 300, early)).toBe(
      'too-soon'
    );
    const later = { ...early, submittedAt: 150 + 25 * HOUR };
    const done = completePart(capped, after, input('quiz'), 300, later);
    expect(typeof done === 'string' ? done : done.parts.quiz.score).toBe(90);
  });

  it('is stuck past the cap until the author gives another attempt', () => {
    const one = failedAttempt(started, input('quiz'), capped, low(1, 150), 200);
    const two = failedAttempt(
      one,
      input('quiz'),
      capped,
      low(2, 150 + 30 * HOUR),
      300
    );
    expect(isStuck(quiz, two)).toBe(true);
    const third = {
      submitted: true,
      pct: 90,
      attempt: 3,
      submittedAt: 150 + 60 * HOUR,
    };
    expect(completePart(capped, two, input('quiz'), 400, third)).toBe('stuck');
    const granted = grantAttempt(capped, 'quiz', two, 500);
    if (typeof granted === 'string') throw new Error(granted);
    expect(granted.attempts?.quiz.extra).toBe(1);
    expect(isStuck(quiz, granted)).toBe(false);
    const done = completePart(capped, granted, input('quiz'), 600, third);
    expect(typeof done === 'string' ? done : done.parts.quiz.score).toBe(90);
  });

  it('gives no attempt to someone who still has some', () => {
    expect(grantAttempt(capped, 'quiz', started, 500)).toBe('not-stuck');
    expect(grantAttempt(capped, 'gone', started, 500)).toBe('not-found');
  });

  it('counts the same submission once when the activity keeps no count', () => {
    const one = failedAttempt(
      started,
      input('quiz'),
      capped,
      low(null, 150),
      200
    );
    expect(attemptNumber(one, 'quiz', low(null, 150))).toBe(1);
    expect(attemptNumber(one, 'quiz', low(null, 150 + 30 * HOUR))).toBe(2);
  });

  it('leaves an uncapped Part alone', () => {
    expect(completePart(module, started, input('quiz'), 200, low(9, 150))).toBe(
      'score-low'
    );
  });

  it('reads attempts back from progress', () => {
    const after = failedAttempt(
      started,
      input('quiz'),
      capped,
      low(1, 150),
      200
    );
    expect(readProgress(after)?.attempts).toEqual(after.attempts);
    expect(
      readModule({
        status: 'published',
        version: 1,
        parts: [
          {
            id: 'q',
            kind: 'quiz',
            itemId: 'x',
            requirement: {
              kind: 'score',
              minPercent: 80,
              maxAttempts: 99,
              waitHours: -3,
            },
          },
        ],
      })?.parts[0].requirement
    ).toEqual({ kind: 'score', minPercent: 80, maxAttempts: 10 });
  });
});

describe('repeating assignments', () => {
  const at = (y: number, m: number, d: number, h = 12) =>
    Date.UTC(y, m - 1, d, h);

  it('reads only well-formed repeat rules', () => {
    expect(readRepeat({ kind: 'yearly', month: 8, day: 15 })).toEqual({
      kind: 'yearly',
      month: 8,
      day: 15,
    });
    expect(readRepeat({ kind: 'after', months: 24 })).toEqual({
      kind: 'after',
      months: 24,
    });
    expect(readRepeat({ kind: 'yearly', month: 13, day: 1 })).toBeUndefined();
    expect(readRepeat({ kind: 'after', months: 0 })).toBeUndefined();
    expect(readRepeat('yearly')).toBeUndefined();
    expect(
      readAssignment({ moduleId: 'm', repeat: { kind: 'after', months: 12 } })
        ?.repeat
    ).toEqual({ kind: 'after', months: 12 });
  });

  it('reopens on the next date after the completion', () => {
    const aug15 = { kind: 'yearly' as const, month: 8, day: 15 };
    expect(renewsAt(aug15, at(2026, 9, 1))).toBe(Date.UTC(2027, 7, 15, 6));
    expect(renewsAt(aug15, at(2026, 3, 1))).toBe(Date.UTC(2026, 7, 15, 6));
    const feb29 = { kind: 'yearly' as const, month: 2, day: 29 };
    expect(renewsAt(feb29, at(2026, 3, 1))).toBe(Date.UTC(2027, 1, 28, 6));
    expect(renewsAt({ kind: 'after', months: 24 }, at(2026, 9, 1))).toBe(
      at(2028, 9, 1)
    );
  });

  it('starts a fresh cycle once a completion has lapsed', () => {
    const done = {
      moduleId: 'm1',
      moduleVersion: 1,
      assignmentId: 'a',
      state: 'completed' as const,
      parts: { read: { at: at(2026, 9, 1) } },
      startedAt: at(2026, 9, 1),
      updatedAt: at(2026, 9, 1),
      completedAt: at(2026, 9, 1),
    };
    const yearly = [{ kind: 'yearly' as const, month: 8, day: 15 }];
    expect(currentCycle(done, yearly, at(2027, 8, 1))).toBe(done);
    expect(currentCycle(done, yearly, at(2027, 8, 16))).toBeNull();
    expect(currentCycle(done, [], at(2030, 1, 1))).toBe(done);
    const open = { ...done, state: 'in-progress' as const, completedAt: null };
    expect(currentCycle(open, yearly, at(2030, 1, 1))).toBe(open);
    const next = completePart(module, null, input('read'), at(2027, 8, 20));
    expect(typeof next === 'string' ? next : next.parts).toEqual({
      read: { at: at(2027, 8, 20) },
    });
  });

  describe('a repeated cycle with a quiz', () => {
    const yearly = [{ kind: 'yearly' as const, month: 8, day: 15 }];
    const capped: PlModule = {
      ...module,
      parts: [
        {
          id: 'quiz',
          kind: 'quiz',
          itemId: 'q1',
          requirement: { kind: 'score', minPercent: 80, maxAttempts: 2 },
        },
      ],
    };
    const firstDone = completePart(
      capped,
      null,
      input('quiz'),
      at(2026, 9, 1),
      {
        submitted: true,
        pct: 90,
        attempt: 2,
        submittedAt: at(2026, 9, 1),
      }
    );
    if (typeof firstDone === 'string') throw new Error(firstDone);
    const stored = readProgress(JSON.parse(JSON.stringify(firstDone)));
    const now = at(2027, 8, 20);
    const fresh = cycleOf(stored, yearly, now, 'a2');

    it('keeps the lifetime attempts out of the new cycle', () => {
      expect(firstDone.attempts?.quiz.used).toBe(2);
      expect(fresh?.parts).toEqual({});
      expect(fresh?.attempts?.quiz).toEqual({
        used: 0,
        failedAt: 0,
        extra: 0,
        base: 2,
      });
      expect(isStuck(capped.parts[0], fresh)).toBe(false);
      const retake = completePart(capped, fresh, input('quiz'), now, {
        submitted: true,
        pct: 85,
        attempt: 3,
        submittedAt: now - 1000,
      });
      expect(typeof retake === 'string' ? retake : retake.state).toBe(
        'completed'
      );
    });

    it('refuses the old result until the quiz is taken again', () => {
      const old = {
        submitted: true,
        pct: 90,
        attempt: 2,
        submittedAt: at(2026, 9, 1),
      };
      expect(completePart(capped, fresh, input('quiz'), now, old)).toBe(
        'not-submitted'
      );
      const again = completePart(capped, fresh, input('quiz'), now, {
        ...old,
        attempt: 3,
        submittedAt: now - 1000,
      });
      expect(typeof again === 'string' ? again : again.state).toBe('completed');
    });

    it('counts misses from the start of the new cycle', () => {
      const miss = (attempt: number, submittedAt: number) => ({
        submitted: true,
        pct: 40,
        attempt,
        submittedAt,
      });
      const first = failedAttempt(
        fresh,
        input('quiz'),
        capped,
        miss(3, now - 3000),
        now
      );
      expect(first.attempts?.quiz.used).toBe(1);
      expect(first.cycleFrom).toBe(fresh?.cycleFrom);
      const second = failedAttempt(
        first,
        input('quiz'),
        capped,
        miss(4, now - 2000),
        now
      );
      expect(isStuck(capped.parts[0], second)).toBe(true);
      expect(
        completePart(capped, second, input('quiz'), now, miss(5, now - 1000))
      ).toBe('stuck');
    });

    it('starts the new cycle on the current assignment', () => {
      expect(fresh?.assignmentId).toBe('a2');
    });

    it('counts a passing attempt that an older completion never recorded', () => {
      const legacy = readProgress({
        ...JSON.parse(JSON.stringify(firstDone)),
        attempts: { quiz: { used: 1, failedAt: 5, extra: 0 } },
      });
      const seeded = cycleOf(legacy, yearly, now, null);
      expect(seeded?.attempts?.quiz.base).toBe(2);
      const noRecord = readProgress({
        ...JSON.parse(JSON.stringify(firstDone)),
        attempts: undefined,
      });
      expect(cycleOf(noRecord, yearly, now, null)?.attempts?.quiz.base).toBe(1);
    });
  });

  describe.each([
    ['guided-learning', 'completedAt'],
    ['mini-app', 'submittedAt'],
    ['flashcards', 'submittedAt'],
  ] as const)('a %s Part in a repeat cycle', (kind, field) => {
    const yearly = [{ kind: 'yearly' as const, month: 8, day: 15 }];
    const unscored: PlModule = {
      ...module,
      parts: [{ id: 'act', kind, itemId: 'i1', requirement: req('submit') }],
    };
    const firstAt = at(2026, 9, 1);
    const now = at(2027, 8, 20);
    const first = completePart(unscored, null, input('act'), firstAt, {
      submitted: true,
      pct: null,
      submittedAt: firstAt - 1000,
    });
    if (typeof first === 'string') throw new Error(first);
    const fresh = cycleOf(first, yearly, now, null);
    const response = (submittedAt: number) => ({ [field]: submittedAt });

    it('refuses the response from the last cycle', () => {
      expect(
        completePart(unscored, fresh, input('act'), now, {
          submitted: true,
          pct: null,
          submittedAt: firstAt - 1000,
        })
      ).toBe('not-submitted');
    });

    it('finishes once a new response comes in', () => {
      const again = completePart(unscored, fresh, input('act'), now, {
        submitted: true,
        pct: null,
        submittedAt: now - 1000,
      });
      expect(typeof again === 'string' ? again : again.state).toBe('completed');
    });

    it('marks only the old response to reset', () => {
      expect(
        staleResponse(unscored, fresh, 'act', response(firstAt - 1000))
      ).toBe(true);
      expect(staleResponse(unscored, fresh, 'act', response(now - 1000))).toBe(
        false
      );
      expect(staleResponse(unscored, fresh, 'act', null)).toBe(false);
      expect(
        staleResponse(unscored, first, 'act', response(firstAt - 1000))
      ).toBe(false);
      expect(
        staleResponse(
          {
            ...unscored,
            parts: [{ ...unscored.parts[0], requirement: req('view') }],
          },
          fresh,
          'act',
          response(firstAt - 1000)
        )
      ).toBe(false);
    });
  });

  it('never marks a first-cycle response to reset', () => {
    const gl: PlModule = {
      ...module,
      parts: [
        {
          id: 'g',
          kind: 'guided-learning',
          itemId: 'g1',
          requirement: req('submit'),
        },
      ],
    };
    expect(staleResponse(gl, null, 'g', { completedAt: 5 })).toBe(false);
  });
});
