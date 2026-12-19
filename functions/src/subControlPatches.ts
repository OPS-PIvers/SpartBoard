export const CONTROLLABLE_KINDS = [
  'quiz',
  'videoActivity',
  'guidedLearning',
  'flashcards',
] as const;
export type ControlKind = (typeof CONTROLLABLE_KINDS)[number];

export const ACTIONS = ['pause', 'resume', 'end'] as const;
export type ControlAction = (typeof ACTIONS)[number];

export type ControlState = 'paused' | 'active' | 'ended';

export interface Patches {
  session: Record<string, unknown>;
  assignment: Record<string, unknown>;
  state: ControlState;
}

export function controlPatches(
  kind: ControlKind,
  action: ControlAction,
  now: number
): Patches {
  if (action === 'pause') {
    return {
      session: {
        status: 'paused',
        autoProgressAt: null,
        endedAt: null,
        pausedAt: now,
      },
      assignment: { status: 'paused', updatedAt: now },
      state: 'paused',
    };
  }
  if (action === 'resume') {
    const marks =
      kind === 'quiz' || kind === 'videoActivity'
        ? { closedAt: null, doneAt: null }
        : {};
    return {
      session: { status: 'active' },
      assignment: { status: 'active', updatedAt: now, ...marks },
      state: 'active',
    };
  }
  if (kind === 'guidedLearning') {
    return {
      session: { closeAt: now },
      assignment: { closeAt: now, updatedAt: now },
      state: 'ended',
    };
  }
  if (kind === 'videoActivity') {
    return {
      session: { status: 'ended', endedAt: now },
      assignment: { status: 'inactive', updatedAt: now, closedAt: now },
      state: 'ended',
    };
  }
  if (kind === 'flashcards') {
    return {
      session: { status: 'ended', endedAt: now, updatedAt: now },
      assignment: { status: 'ended', endedAt: now, updatedAt: now },
      state: 'ended',
    };
  }
  return {
    session: { status: 'ended', endedAt: now, autoProgressAt: null },
    assignment: { status: 'inactive', updatedAt: now, closedAt: now },
    state: 'ended',
  };
}

export function hasOpenPause(spans: unknown, pausedAt: unknown): boolean {
  const prior = Array.isArray(spans)
    ? (spans as { from: number; to: number }[])
    : [];
  const lastTo = prior.length ? prior[prior.length - 1].to : 0;
  return typeof pausedAt === 'number' && pausedAt > lastTo;
}

export function appendPauseSpan(
  spans: unknown,
  pausedAt: unknown,
  now: number
): { from: number; to: number }[] | null {
  if (typeof pausedAt !== 'number' || !(now > pausedAt)) return null;
  const prior = Array.isArray(spans)
    ? (spans as { from: number; to: number }[])
    : [];
  const lastTo = prior.length ? prior[prior.length - 1].to : 0;
  if (pausedAt <= lastTo) return null;
  return [...prior, { from: pausedAt, to: now }].slice(-100);
}
