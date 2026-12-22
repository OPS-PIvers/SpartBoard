import type { WebTourLocator } from '@/types';
import { fixKey } from './web/fixClues';
import {
  parseWebTourLocator,
  type WebTourProgressMessage,
} from './web/extensionProtocol';

export interface TourRun {
  v: number;
  startedAt: number;
  furthest: number;
  done: boolean;
  exit?: number;
  misses: string[];
  surface?: 'web';
  weak?: string[];
  fixes?: Record<string, WebTourLocator>;
  admin?: true;
}

export type WebTourMatch = Extract<
  WebTourProgressMessage,
  { type: 'web-tour/step' }
>['match'];

export const MAX_RUN_MISSES = 50;
export const MAX_RUN_STEP = 500;
const stepIndex = (n: number) =>
  Math.min(Math.max(Math.trunc(n) || 0, 0), MAX_RUN_STEP);
export const TOUR_RUN_WRITE_INTERVAL_MS = 30_000;

const isInt = (v: unknown): v is number => Number.isInteger(v);

export function parseTourRun(data: unknown): TourRun | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (!isInt(d.v) || !isInt(d.furthest) || !Array.isArray(d.misses)) {
    return null;
  }
  return {
    v: d.v,
    startedAt: isInt(d.startedAt) ? d.startedAt : 0,
    furthest: d.furthest,
    done: d.done === true,
    ...(isInt(d.exit) ? { exit: d.exit } : {}),
    misses: d.misses.filter((m): m is string => typeof m === 'string'),
    ...(d.surface === 'web' ? { surface: 'web' as const } : {}),
    ...(Array.isArray(d.weak)
      ? { weak: d.weak.filter((w): w is string => typeof w === 'string') }
      : {}),
    ...parseFixes(d.fixes),
    ...(d.admin === true ? { admin: true as const } : {}),
  };
}

function parseFixes(raw: unknown): Pick<TourRun, 'fixes'> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const fixes: Record<string, WebTourLocator> = {};
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    const locator = parseWebTourLocator(value);
    if (locator) fixes[id] = locator;
  }
  return Object.keys(fixes).length ? { fixes } : {};
}

export interface TourRunLog {
  update: (patch: Partial<Pick<TourRun, 'furthest'>>) => void;
  miss: (stepId: string) => void;
  match: (stepId: string, match: WebTourMatch) => void;
  suggest: (stepId: string, locator: WebTourLocator) => void;
  end: (patch: Pick<TourRun, 'done'> & Pick<Partial<TourRun>, 'exit'>) => void;
  flush: () => void;
}

export function startTourRunLog(
  setId: string,
  _uid: string,
  start: Pick<TourRun, 'v' | 'furthest' | 'surface'> & {
    from?: TourRun;
    admin?: boolean;
  },
  write: (run: TourRun) => Promise<void>,
  intervalMs = TOUR_RUN_WRITE_INTERVAL_MS,
  onError: (err: unknown, setId: string) => void = () => undefined
): TourRunLog {
  const v = Number.isFinite(start.v) ? Math.trunc(start.v) : 0;
  const from = start.from?.v === v && !start.from.done ? start.from : null;
  let run: TourRun = {
    v,
    startedAt: from?.startedAt ?? Date.now(),
    furthest: Math.max(from?.furthest ?? 0, stepIndex(start.furthest)),
    done: false,
    misses: from?.misses ?? [],
    ...(start.surface === 'web'
      ? {
          surface: 'web' as const,
          weak: from?.weak ?? [],
          ...(from?.fixes ? { fixes: from.fixes } : {}),
          ...(start.admin ? { admin: true as const } : {}),
        }
      : {}),
  };
  let dirty = true;
  let ended = false;
  let lastWrite = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!dirty) return;
    dirty = false;
    lastWrite = Date.now();
    write(run).catch((err: unknown) => onError(err, setId));
  };
  const schedule = () => {
    if (timer || ended) return;
    timer = setTimeout(flush, Math.max(0, lastWrite + intervalMs - Date.now()));
  };
  flush();

  return {
    update: (patch) => {
      if (ended) return;
      const furthest = Math.max(run.furthest, stepIndex(patch.furthest ?? 0));
      if (furthest === run.furthest) return;
      run = { ...run, furthest };
      dirty = true;
      schedule();
    },
    miss: (stepId) => {
      if (
        ended ||
        run.misses.includes(stepId) ||
        run.misses.length >= MAX_RUN_MISSES
      )
        return;
      run = { ...run, misses: [...run.misses, stepId] };
      dirty = true;
      schedule();
    },
    match: (stepId, match) => {
      if (ended) return;
      const hasMiss = run.misses.includes(stepId);
      const weakOf = (w: string) => w.slice(0, w.lastIndexOf(':')) === stepId;
      const oldWeak = (run.weak ?? []).find(weakOf);
      const nextWeak =
        match === 'text' || match === 'css' || match === 'score'
          ? `${stepId}:${match}`
          : undefined;
      if ((match === 'none') === hasMiss && oldWeak === nextWeak) return;
      let misses = run.misses.filter((id) => id !== stepId);
      if (match === 'none' && misses.length < MAX_RUN_MISSES) {
        misses = [...misses, stepId];
      }
      let weak = (run.weak ?? []).filter((w) => !weakOf(w));
      if (nextWeak && weak.length < MAX_RUN_MISSES) weak = [...weak, nextWeak];
      run = { ...run, misses, ...(run.surface === 'web' ? { weak } : {}) };
      if (match === 'role' && run.fixes?.[stepId]) {
        const { [stepId]: _gone, ...fixes } = run.fixes;
        run = { ...run, fixes };
      }
      dirty = true;
      schedule();
    },
    suggest: (stepId, locator) => {
      if (ended || run.surface !== 'web') return;
      const struggled =
        run.misses.includes(stepId) ||
        (run.weak ?? []).some((w) => w.slice(0, w.lastIndexOf(':')) === stepId);
      const fixes = run.fixes ?? {};
      if (!struggled) return;
      if (!(stepId in fixes) && Object.keys(fixes).length >= MAX_RUN_MISSES)
        return;
      const had = fixes[stepId];
      if (had && fixKey(had) === fixKey(locator)) return;
      run = { ...run, fixes: { ...fixes, [stepId]: locator } };
      dirty = true;
      schedule();
    },
    end: (patch) => {
      if (ended) return;
      ended = true;
      run = { ...run, done: patch.done };
      if (!patch.done && patch.exit !== undefined)
        run.exit = stepIndex(patch.exit);
      dirty = true;
      flush();
    },
    flush,
  };
}
