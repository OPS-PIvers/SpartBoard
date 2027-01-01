import { parseTourRun, type TourRun } from '@/components/tours/tourRunLog';
import type { TourListCache } from '../tourList';
import { isMessage, targetedFrom, type PlaybackStep } from './progress';
import { matchesUrlPattern } from './urlPattern';

export interface SavedPosition {
  index: number;
  steps: number;
  page: string;
  first: number;
}

export interface PositionRecord extends SavedPosition {
  v: number;
  at: number;
  run: TourRun;
}

export const RESUME_PREFIX = 'wt:resume:';
export const RUN_PREFIX = 'wt:run:';
export const POSITION_KEPT_MS = 14 * 24 * 60 * 60 * 1000;

const resumeKey = (setId: string) => `${RESUME_PREFIX}${setId}`;

export function stepPages(steps: readonly PlaybackStep[]): string[] {
  const last = steps.filter((s) => !isMessage(s)).at(-1);
  return steps.map(
    (_, i) => (steps[targetedFrom(steps, i)] ?? last)?.urlPattern ?? ''
  );
}

export function positionAt(
  pages: readonly string[],
  index: number
): SavedPosition | null {
  const page = pages[index];
  if (!page) return null;
  let first = index;
  while (first > 0 && pages[first - 1] === page) first -= 1;
  return { index, steps: pages.length, page, first };
}

export const isOnPage = (at: SavedPosition, url: string | undefined): boolean =>
  !!url && matchesUrlPattern(at.page, url);

export const landingIndex = (
  at: SavedPosition,
  url: string | undefined
): number => (isOnPage(at, url) ? at.index : at.first);

const isCount = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 0;

export function parsePosition(
  raw: unknown,
  setId: string
): PositionRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const { v, index, at, steps, page, first, run } = raw as Record<
    string,
    unknown
  >;
  const parsedRun = parseTourRun(run, setId);
  if (!parsedRun || !isCount(v) || !isCount(at)) return null;
  if (!isCount(index) || !isCount(steps) || !isCount(first)) return null;
  if (index >= steps || first > index) return null;
  if (typeof page !== 'string' || !page) return null;
  return { v, index, at, steps, page, first, run: parsedRun };
}

function isOutdated(
  record: PositionRecord,
  setId: string,
  list: TourListCache | undefined,
  now: number
): boolean {
  if (now - record.at > POSITION_KEPT_MS) return true;
  if (!list) return false;
  const listed = list.tours.find((t) => t.id === setId);
  return listed ? listed.version > record.v : list.at >= record.at;
}

export interface PositionDeps {
  load(key: string): Promise<unknown>;
  loadAll(): Promise<Record<string, unknown>>;
  save(entries: Record<string, unknown>): Promise<void>;
  remove(keys: string[]): Promise<void>;
  list(): Promise<TourListCache | undefined>;
  isRunning(setId: string): Promise<boolean>;
  now(): number;
}

export function createSavedPositions(deps: PositionDeps) {
  const check = async (
    setId: string,
    raw: unknown
  ): Promise<PositionRecord | null> => {
    if (raw === undefined) return null;
    const record = parsePosition(raw, setId);
    if (record && !isOutdated(record, setId, await deps.list(), deps.now()))
      return record;
    await deps.remove([resumeKey(setId)]);
    return null;
  };

  return {
    read: async (setId: string) =>
      check(setId, await deps.load(resumeKey(setId))),

    async stopped(): Promise<Record<string, SavedPosition>> {
      const out: Record<string, SavedPosition> = {};
      for (const [key, raw] of Object.entries(await deps.loadAll())) {
        if (!key.startsWith(RESUME_PREFIX)) continue;
        const setId = key.slice(RESUME_PREFIX.length);
        const record = await check(setId, raw);
        if (!record || (await deps.isRunning(setId))) continue;
        const { index, steps, page, first } = record;
        out[setId] = { index, steps, page, first };
      }
      return out;
    },

    async save(setId: string, at: SavedPosition, run: TourRun) {
      const record: PositionRecord = { ...at, v: run.v, at: deps.now(), run };
      await deps.save({ [resumeKey(setId)]: record });
    },

    drop: (setId: string) => deps.remove([resumeKey(setId)]),
  };
}

export type SavedPositions = ReturnType<typeof createSavedPositions>;
