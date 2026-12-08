// Adds up the daily tour prompt counts written by recordTourPromptsV1.
export type TourPromptSource = 'first-use' | 'widget-update';

export interface TourPromptTotals {
  shown: number;
  played: number;
  dismissed: number;
  /** Shown but neither started nor dismissed: the toast timed out or the note was closed another way. */
  ignored: number;
}

export interface TourPromptRow extends TourPromptTotals {
  source: TourPromptSource;
  widget: string;
  setId: string;
}

export interface TourPromptDay extends TourPromptTotals {
  day: string;
}

export interface TourPromptSummary {
  totals: TourPromptTotals;
  rows: TourPromptRow[];
  days: TourPromptDay[];
}

const num = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;

const empty = (): TourPromptTotals => ({
  shown: 0,
  played: 0,
  dismissed: 0,
  ignored: 0,
});

const add = (into: TourPromptTotals, d: Record<string, unknown>) => {
  into.shown += num(d.shown);
  into.played += num(d.played);
  into.dismissed += num(d.dismissed);
};

const withIgnored = <T extends TourPromptTotals>(t: T): T => ({
  ...t,
  ignored: Math.max(0, t.shown - t.played - t.dismissed),
});

/** Totals, one row per prompt (widget, tour and where it showed) and one entry per day from `since` to `today`. */
export function summarizeTourPrompts(
  docs: readonly Record<string, unknown>[],
  since: string,
  today: string
): TourPromptSummary {
  const totals = empty();
  const rows = new Map<string, TourPromptRow>();
  const days = new Map<string, TourPromptDay>();
  for (const d of docs) {
    if (typeof d.day !== 'string' || d.day < since || d.day > today) continue;
    if (d.source !== 'first-use' && d.source !== 'widget-update') continue;
    if (typeof d.widget !== 'string' || typeof d.setId !== 'string') continue;
    add(totals, d);
    const key = `${d.source}|${d.widget}|${d.setId}`;
    const row = rows.get(key) ?? {
      source: d.source,
      widget: d.widget,
      setId: d.setId,
      ...empty(),
    };
    add(row, d);
    rows.set(key, row);
    const day = days.get(d.day) ?? { day: d.day, ...empty() };
    add(day, d);
    days.set(d.day, day);
  }
  const filled: TourPromptDay[] = [];
  for (let day = since; day <= today; day = nextDay(day)) {
    filled.push(withIgnored(days.get(day) ?? { day, ...empty() }));
  }
  return {
    totals: withIgnored(totals),
    rows: [...rows.values()]
      .map(withIgnored)
      .sort((a, b) => b.shown - a.shown || a.widget.localeCompare(b.widget)),
    days: filled,
  };
}

/** The YYYY-MM-DD after this one. */
export function nextDay(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Today's YYYY-MM-DD in Central time, matching the days the server writes. */
export const centralDay = (ms: number): string =>
  new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });

/** Share of shown prompts that were started, as a whole percent. */
export const startRate = (t: TourPromptTotals): string =>
  t.shown > 0 ? `${Math.round((t.played / t.shown) * 100)}%` : '—';
