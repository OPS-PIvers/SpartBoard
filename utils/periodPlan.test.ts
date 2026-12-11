import { describe, expect, it } from 'vitest';
import {
  BELL_CLOSE_CUSHION_MS,
  buildPeriodAccess,
  buildPeriodGate,
  initialAssignStatus,
  periodAccessClassEdits,
  periodKeyForRoster,
  resolveRowWindow,
  type PeriodRoster,
} from './periodPlan';

const sso: PeriodRoster = {
  id: 'r1',
  name: 'P1 Algebra',
  classlinkClassId: 'cl-1',
  bellPeriod: { buildingId: 'high', periodId: 'P1' },
};
const test: PeriodRoster = { id: 'r2', name: 'P3 Test', testClassId: 't-3' };
const local: PeriodRoster = { id: 'r3', name: 'P5 Local' };

const bell = { openAt: 1_000, closeAt: 2_000 };

describe('periodKeyForRoster', () => {
  it('keys by the class claim, else the roster', () => {
    expect(periodKeyForRoster(sso)).toBe('cl-1');
    expect(periodKeyForRoster(test)).toBe('t-3');
    expect(periodKeyForRoster(local)).toBe('roster:r3');
  });
});

describe('buildPeriodAccess', () => {
  it('closes every period in assessment mode', () => {
    const pa = buildPeriodAccess({
      plan: { mode: 'assessment' },
      rosters: [sso, test, local],
      sharedWindow: { openAt: 5, closeAt: 9 },
      bellWindow: () => bell,
    });
    expect(pa).toEqual({
      'cl-1': {
        state: 'closed',
        openAt: null,
        closeAt: null,
        bellPeriodId: 'P1',
        verified: true,
        label: 'P1 Algebra',
        rosterId: 'r1',
      },
      't-3': {
        state: 'closed',
        openAt: null,
        closeAt: null,
        bellPeriodId: null,
        verified: true,
        label: 'P3 Test',
        rosterId: 'r2',
      },
      'roster:r3': {
        state: 'closed',
        openAt: null,
        closeAt: null,
        bellPeriodId: null,
        verified: false,
        label: 'P5 Local',
        rosterId: 'r3',
      },
    });
  });

  it('opens each period on its own window in assignment mode', () => {
    const pa = buildPeriodAccess({
      plan: {
        mode: 'assignment',
        rows: {
          r1: { source: 'bell' },
          r2: { source: 'custom', openAt: 7, closeAt: 8 },
        },
      },
      rosters: [sso, test, local],
      sharedWindow: { openAt: 5 },
      bellWindow: (r) => (r.id === 'r1' ? bell : null),
    });
    expect(pa['cl-1']).toMatchObject({
      state: 'open',
      openAt: bell.openAt,
      closeAt: bell.closeAt + BELL_CLOSE_CUSHION_MS,
    });
    expect(pa['t-3']).toMatchObject({ state: 'open', openAt: 7, closeAt: 8 });
    expect(pa['roster:r3']).toMatchObject({
      state: 'open',
      openAt: 5,
      closeAt: null,
    });
  });

  it('lets the first roster win a shared class id', () => {
    const pa = buildPeriodAccess({
      plan: { mode: 'assessment' },
      rosters: [sso, { ...sso, id: 'r9', name: 'Copy' }],
      sharedWindow: {},
      bellWindow: () => null,
    });
    expect(Object.keys(pa)).toEqual(['cl-1']);
    expect(pa['cl-1'].label).toBe('P1 Algebra');
  });
});

describe('resolveRowWindow', () => {
  it('falls back to the shared window when the bell has no period that day', () => {
    expect(
      resolveRowWindow(
        { source: 'bell' },
        { openAt: 5, closeAt: 9 },
        () => null
      )
    ).toEqual({ openAt: 5, closeAt: 9 });
  });
});

describe('buildPeriodGate', () => {
  const bellWindow = () => bell;

  it('gives each targeted class its own period', () => {
    const gate = buildPeriodGate({
      plan: { mode: 'assessment' },
      rosters: [sso, test],
      sharedWindow: {},
      bellWindow,
    });
    expect(gate?.accessMode).toBe('assessment');
    expect(Object.keys(gate?.periodAccess ?? {})).toEqual(['cl-1', 't-3']);
  });

  it('defaults to in-class assessment with every period closed', () => {
    const gate = buildPeriodGate({
      plan: undefined,
      rosters: [sso, local],
      sharedWindow: { openAt: 5, closeAt: 9 },
      bellWindow,
    });
    expect(gate?.accessMode).toBe('assessment');
    expect(gate?.periodAccess['cl-1']).toMatchObject({
      state: 'closed',
      openAt: null,
      closeAt: null,
    });
  });

  it('stays legacy with the flag off, one roster, or one shared class id', () => {
    const args = { plan: undefined, sharedWindow: {} };
    expect(
      buildPeriodGate({ ...args, rosters: [sso, test], bellWindow: undefined })
    ).toBeUndefined();
    expect(buildPeriodGate({ ...args, rosters: [sso], bellWindow })).toBe(
      undefined
    );
    expect(
      buildPeriodGate({
        ...args,
        rosters: [sso, { ...sso, id: 'r9' }],
        bellWindow,
      })
    ).toBeUndefined();
  });

  it('gates each class on its own time without bell periods', () => {
    const gate = buildPeriodGate({
      plan: {
        mode: 'assignment',
        eachClass: true,
        rows: {
          r1: { source: 'custom', openAt: 10, closeAt: 20 },
          r3: { source: 'custom', openAt: 30, closeAt: 40 },
        },
      },
      rosters: [sso, local],
      sharedWindow: { openAt: 10, closeAt: 40 },
      bellWindow: undefined,
    });
    expect(gate?.accessMode).toBe('assignment');
    expect(gate?.periodAccess['cl-1']).toMatchObject({
      state: 'open',
      openAt: 10,
      closeAt: 20,
    });
    expect(gate?.periodAccess['roster:r3']).toMatchObject({
      state: 'open',
      openAt: 30,
      closeAt: 40,
    });
  });

  it('gives several classes on a Scheduled assign their own rows without bell periods', () => {
    const gate = buildPeriodGate({
      plan: { mode: 'assignment' },
      rosters: [sso, test, local],
      sharedWindow: { openAt: 5, closeAt: 9 },
      bellWindow: undefined,
    });
    expect(gate?.accessMode).toBe('assignment');
    expect(Object.keys(gate?.periodAccess ?? {})).toEqual([
      'cl-1',
      't-3',
      'roster:r3',
    ]);
    expect(gate?.periodAccess['t-3']).toMatchObject({
      state: 'open',
      openAt: 5,
      closeAt: 9,
    });
    expect(
      buildPeriodGate({
        plan: { mode: 'assignment' },
        rosters: [sso],
        sharedWindow: { openAt: 5, closeAt: 9 },
        bellWindow: undefined,
      })
    ).toBeUndefined();
  });

  it('keeps a Manual start closed even with a time for each class', () => {
    const gate = buildPeriodGate({
      plan: { mode: 'assignment', eachClass: true },
      rosters: [sso, local],
      sharedWindow: {},
      bellWindow: undefined,
      manualStart: true,
    });
    expect(gate?.accessMode).toBe('assessment');
  });

  it('gates one class or no bell schedule on every class, open on the shared window', () => {
    const one = buildPeriodGate({
      plan: undefined,
      rosters: [sso],
      sharedWindow: { openAt: 5, closeAt: 9 },
      bellWindow: undefined,
      everyClass: true,
    });
    expect(one?.accessMode).toBe('assignment');
    expect(one?.periodAccess['cl-1']).toMatchObject({
      state: 'open',
      openAt: 5,
      closeAt: 9,
    });
    const many = buildPeriodGate({
      plan: {
        mode: 'assignment',
        rows: { r2: { source: 'custom', openAt: 6, closeAt: 8 } },
      },
      rosters: [sso, test],
      sharedWindow: { openAt: 5, closeAt: 9 },
      bellWindow: undefined,
      everyClass: true,
    });
    expect(many?.periodAccess['t-3']).toMatchObject({ openAt: 6, closeAt: 8 });
    expect(many?.periodAccess['cl-1']).toMatchObject({ openAt: 5, closeAt: 9 });
  });

  it('keeps Manual closed until started with every class on', () => {
    const gate = buildPeriodGate({
      plan: undefined,
      rosters: [sso],
      sharedWindow: {},
      bellWindow: undefined,
      manualStart: true,
      everyClass: true,
    });
    expect(gate?.accessMode).toBe('assessment');
    expect(gate?.periodAccess['cl-1'].state).toBe('closed');
  });

  it('still needs a class with every class on', () => {
    expect(
      buildPeriodGate({
        plan: undefined,
        rosters: [],
        sharedWindow: {},
        bellWindow: undefined,
        everyClass: true,
      })
    ).toBeUndefined();
  });

  it('gates a single class for a manual start, closed until started', () => {
    const gate = buildPeriodGate({
      plan: { mode: 'assignment' },
      rosters: [sso],
      sharedWindow: {},
      bellWindow,
      manualStart: true,
    });
    expect(gate?.accessMode).toBe('assessment');
    expect(Object.keys(gate?.periodAccess ?? {})).toEqual(['cl-1']);
    expect(gate?.periodAccess['cl-1']).toMatchObject({
      state: 'closed',
      openAt: null,
      closeAt: null,
    });
  });

  it('locks every class at a Manual due date', () => {
    const gate = buildPeriodGate({
      plan: undefined,
      rosters: [sso, local],
      sharedWindow: { closeAt: 9 },
      bellWindow,
      manualStart: true,
    });
    expect(Object.values(gate?.periodAccess ?? {})).toEqual([
      expect.objectContaining({ state: 'closed', closeAt: 9 }),
      expect.objectContaining({ state: 'closed', closeAt: 9 }),
    ]);
  });

  it('gates a manual start without bell periods', () => {
    const gate = buildPeriodGate({
      plan: undefined,
      rosters: [local],
      sharedWindow: {},
      bellWindow: undefined,
      manualStart: true,
    });
    expect(gate?.accessMode).toBe('assessment');
    expect(gate?.periodAccess['roster:r3']).toMatchObject({
      state: 'closed',
      bellPeriodId: null,
    });
  });
});

describe('periodAccessClassEdits', () => {
  const open = (rosterId: string, label: string) => ({
    state: 'open' as const,
    openAt: 10,
    closeAt: 20,
    bellPeriodId: null,
    verified: true,
    label,
    rosterId,
  });

  it('writes nothing when the classes are unchanged', () => {
    expect(
      periodAccessClassEdits({
        periodAccess: { 'cl-1': open('r1', 'P1 Algebra') },
        accessMode: 'assignment',
        rosters: [sso],
        window: { openAt: 10, closeAt: 20 },
      })
    ).toEqual({});
  });

  it('removes an unchecked class and opens a new one on its row window', () => {
    expect(
      periodAccessClassEdits({
        periodAccess: {
          'cl-1': open('r1', 'P1 Algebra'),
          't-3': open('r2', 'P3 Test'),
        },
        accessMode: 'assignment',
        rosters: [sso, local],
        window: {
          openAt: 10,
          closeAt: 40,
          periodPlan: {
            mode: 'assignment',
            rows: { r3: { source: 'custom', openAt: 30, closeAt: 40 } },
          },
        },
      })
    ).toEqual({
      't-3': null,
      'roster:r3': {
        state: 'open',
        openAt: 30,
        closeAt: 40,
        bellPeriodId: null,
        verified: false,
        label: 'P5 Local',
        rosterId: 'r3',
      },
    });
  });

  it('adds a new class closed on a Manual session', () => {
    const edits = periodAccessClassEdits({
      periodAccess: { 'cl-1': { ...open('r1', 'P1'), state: 'closed' } },
      accessMode: 'assessment',
      rosters: [sso, test],
      window: { openAt: 10, closeAt: 20 },
    });
    expect(Object.keys(edits)).toEqual(['t-3']);
    expect(edits['t-3']).toMatchObject({
      state: 'closed',
      openAt: null,
      closeAt: null,
      rosterId: 'r2',
    });
  });

  it('locks a class added to a Manual due date at the due', () => {
    const edits = periodAccessClassEdits({
      periodAccess: { 'cl-1': { ...open('r1', 'P1'), state: 'closed' } },
      accessMode: 'assessment',
      rosters: [sso, test],
      window: { openAt: 10, closeAt: 20, dueLockAt: 50 },
    });
    expect(edits['t-3']).toMatchObject({ state: 'closed', closeAt: 50 });
  });

  it('keeps a row whose roster was linked to ClassLink after assign', () => {
    expect(
      periodAccessClassEdits({
        periodAccess: { 'roster:r1': open('r1', 'P1 Algebra') },
        accessMode: 'assignment',
        rosters: [sso],
        window: { openAt: 10, closeAt: 20 },
      })
    ).toEqual({});
  });
});

describe('initialAssignStatus', () => {
  it('opens a one-class assignment scheduled for later by its open time, with no Start click', () => {
    expect(initialAssignStatus({ gated: false, opensLater: true })).toBe(
      'active'
    );
  });

  it('keeps an ungated assignment that opens now paused until Start', () => {
    expect(initialAssignStatus({ gated: false, opensLater: false })).toBe(
      'paused'
    );
  });

  it('leaves a per-class gated assignment active', () => {
    expect(initialAssignStatus({ gated: true, opensLater: false })).toBe(
      'active'
    );
  });
});
