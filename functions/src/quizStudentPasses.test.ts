import { describe, expect, it } from 'vitest';
import { overridePass, quizPassChanges } from './quizStudentPasses';

const NOW = 1_000;

describe('overridePass', () => {
  it('needs both an open and a later close', () => {
    expect(overridePass({ openAt: 10, closeAt: 20 })).toEqual({
      from: 10,
      until: 20,
    });
    expect(overridePass({ closeAt: 20 })).toBeNull();
    expect(overridePass({ openAt: 20, closeAt: 20 })).toBeNull();
    expect(overridePass(null)).toBeNull();
  });
});

describe('quizPassChanges', () => {
  const base = { access: {}, accessFrom: {}, hold: null, now: NOW };

  it('writes a pass and its hold for a new student window', () => {
    const out = quizPassChanges({
      ...base,
      prior: new Map(),
      next: new Map([
        ['u1', { openAt: 2_000, closeAt: 3_000 }],
        ['u2', { openAt: 500, closeAt: 4_000, timeMultiplier: 2 }],
      ]),
    });
    expect([...out.passes]).toEqual([
      ['u1', { from: 2_000, until: 3_000 }],
      ['u2', { from: 500, until: 4_000 }],
    ]);
    expect(out.hold).toEqual({
      until: 4_000,
      students: {
        u1: { from: 2_000, until: 3_000 },
        u2: { from: null, until: 4_000 },
      },
    });
  });

  it('leaves an unchanged window and its pass alone', () => {
    const w = { openAt: 2_000, closeAt: 3_000 };
    const out = quizPassChanges({
      ...base,
      access: { u1: 9_000 },
      accessFrom: { u1: 8_000 },
      prior: new Map([['u1', w]]),
      next: new Map([['u1', { ...w, readAloud: true }]]),
    });
    expect(out.passes.size).toBe(0);
    expect(out.hold).toBeUndefined();
  });

  it('removes only the pass the window wrote', () => {
    const w = { openAt: 2_000, closeAt: 3_000 };
    const hold = {
      until: 3_000,
      students: { u1: { from: 2_000, until: 3_000 } },
    };
    const removed = quizPassChanges({
      ...base,
      hold,
      access: { u1: 3_000 },
      accessFrom: { u1: 2_000 },
      prior: new Map([['u1', w]]),
      next: new Map([['u1', null]]),
    });
    expect([...removed.passes]).toEqual([['u1', null]]);
    expect(removed.hold).toEqual({ until: NOW, students: {} });

    // The monitor moved this student's time, so the pass is the teacher's now.
    const moved = quizPassChanges({
      ...base,
      hold,
      access: { u1: 7_000 },
      accessFrom: { u1: 6_000 },
      prior: new Map([['u1', w]]),
      next: new Map([['u1', {}]]),
    });
    expect(moved.passes.size).toBe(0);
    expect(moved.hold).toBeUndefined();
  });

  it('never writes a pass for a close-only shift', () => {
    const out = quizPassChanges({
      ...base,
      prior: new Map(),
      next: new Map([['u1', { closeAt: 3_000 }]]),
    });
    expect(out.passes.size).toBe(0);
  });
});
