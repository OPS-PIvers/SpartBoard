import { describe, expect, it } from 'vitest';
import { ownTimesChanges, ownTimesPass } from './quizOwnTimes';

const HOUR = 3_600_000;
const NOW = 100 * HOUR;
const at = (h: number) => NOW + h * HOUR;
const scheduled = { state: 'open', openAt: at(2), closeAt: at(3) };
const manualNotStarted = { state: 'closed', closedAt: null };
const manualOpen = { state: 'open', openAt: null, closeAt: null };

describe('ownTimesPass', () => {
  const pass = (
    o: { openAt?: number; closeAt?: number },
    row: Record<string, unknown>,
    runCloses: (number | null)[] = []
  ) => ownTimesPass(o, row, runCloses, NOW);

  it('uses both of the student times whatever the class does', () => {
    const own = { openAt: at(1), closeAt: at(5) };
    for (const row of [scheduled, manualNotStarted, manualOpen, {}])
      expect(pass(own, row)).toEqual({ from: at(1), until: at(5) });
  });

  it('writes nothing for a close-only shift, a backwards one or one that is over', () => {
    expect(pass({ closeAt: at(5) }, scheduled)).toBeNull();
    expect(pass({ openAt: at(5), closeAt: at(1) }, scheduled)).toBeNull();
    expect(pass({ openAt: at(-2), closeAt: at(-1) }, scheduled)).toBeNull();
  });

  it('runs an earlier Opens alone to the class close', () => {
    expect(pass({ openAt: at(1) }, scheduled)).toEqual({
      from: at(1),
      until: at(3),
    });
  });

  it('leaves a later Opens alone to the class when the class is still going', () => {
    expect(pass({ openAt: at(2.5) }, scheduled)).toBeNull();
    expect(pass({ openAt: at(1) }, manualOpen)).toBeNull();
  });

  it('gives a day when no close comes after the student opens', () => {
    const day = { from: at(1), until: at(25) };
    expect(pass({ openAt: at(1) }, manualNotStarted)).toEqual(day);
    expect(
      pass({ openAt: at(1) }, { state: 'closed', closedAt: at(-1) })
    ).toEqual(day);
    expect(
      pass({ openAt: at(1) }, { ...scheduled, openAt: at(-3), closeAt: at(-2) })
    ).toEqual(day);
    expect(pass({ openAt: at(1) }, manualNotStarted, [at(4)])).toEqual({
      from: at(1),
      until: at(4),
    });
  });

  it('never lets a student in after the class that covered their Opens closed', () => {
    expect(
      pass(
        { openAt: at(-4) },
        { ...scheduled, openAt: at(-3), closeAt: at(-2) }
      )
    ).toBeNull();
    expect(
      pass({ openAt: at(-4) }, { state: 'closed', closedAt: at(-2) })
    ).toBeNull();
  });
});

describe('ownTimesChanges', () => {
  const run = (
    session: Record<string, unknown>,
    override: { openAt?: number; closeAt?: number } | null
  ) =>
    ownTimesChanges({
      session: { periodAccess: { c: scheduled }, ...session },
      next: new Map([['u', override]]),
      classIdByUid: new Map([['u', 'c']]),
      runCloseAt: null,
      now: NOW,
    });
  const own = { openAt: at(1), closeAt: at(5) };
  const written = {
    studentAccess: { u: at(5) },
    studentAccessFrom: { u: at(1) },
    studentOwnTimes: { u: { ...own, from: at(1), until: at(5) } },
  };
  const letIn = { studentAccess: { u: at(0.5) } };

  it('writes the pass with a mark and holds only a closed run', () => {
    const out = run({}, own);
    expect(out.passes.get('u')).toEqual({ from: at(1), until: at(5) });
    expect(out.marks.get('u')).toEqual(written.studentOwnTimes.u);
    expect(out.hold).toBeUndefined();
    expect(
      run({ periodAccess: { c: { state: 'closed', closedAt: at(-1) } } }, own)
        .hold
    ).toEqual({
      until: at(5),
      students: { u: { from: at(1), until: at(5) } },
    });
  });

  it('marks a later Opens in an open class without a pass', () => {
    const out = run({}, { openAt: at(2.5) });
    expect(out.passes.size).toBe(0);
    expect(out.marks.get('u')).toEqual({ openAt: at(2.5) });
  });

  it('leaves a pass the teacher set running', () => {
    const out = run(letIn, own);
    expect(out.passes.size).toBe(0);
    expect(out.marks.get('u')).toEqual(own);
    const cleared = run({ ...written, ...letIn, studentAccessFrom: {} }, null);
    expect(cleared.passes.size).toBe(0);
    expect(cleared.marks.get('u')).toBeNull();
  });

  it('writes the student times once the teacher pass is over', () => {
    const out = run(
      { studentAccess: { u: at(-1) }, studentOwnTimes: { u: own } },
      own
    );
    expect(out.passes.get('u')).toEqual({ from: at(1), until: at(5) });
  });

  it('moves and clears its own pass', () => {
    const moved = run(written, { openAt: at(2), closeAt: at(6) });
    expect(moved.passes.get('u')).toEqual({ from: at(2), until: at(6) });
    const closeOnly = run(written, { closeAt: at(6) });
    expect(closeOnly.passes.get('u')).toBeNull();
    expect(closeOnly.marks.get('u')).toBeNull();
    const cleared = run(written, null);
    expect(cleared.passes.get('u')).toBeNull();
    expect(cleared.marks.get('u')).toBeNull();
  });

  it('changes nothing for the same times or a student with no shift', () => {
    for (const out of [
      run(written, own),
      run({ studentOwnTimes: written.studentOwnTimes }, own),
      run(letIn, null),
      run({}, { closeAt: at(6) }),
    ]) {
      expect(out.passes.size).toBe(0);
      expect(out.marks.size).toBe(0);
    }
  });
});
