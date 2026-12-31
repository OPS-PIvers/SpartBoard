export interface AppErrorRow {
  key: string;
  audience: 'teacher' | 'student';
  scope: string;
  code: string;
  page: string;
  times: number;
  people: number;
  firstDay: string;
  lastDay: string;
  timesByDay: Record<string, number>;
}

export interface HelpSearchRow {
  query: string;
  times: number;
  people: number;
  lastDay: string;
}

export interface AppSignalSummary {
  errors: AppErrorRow[];
  searches: HelpSearchRow[];
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '');

interface Bucket<T> {
  row: T;
  people: Set<string>;
}

export function summarizeAppSignals(
  docs: readonly Record<string, unknown>[],
  since: string
): AppSignalSummary {
  const errors = new Map<string, Bucket<AppErrorRow>>();
  const searches = new Map<string, Bucket<HelpSearchRow>>();
  for (const d of docs) {
    const day = text(d.day);
    const times = typeof d.count === 'number' ? d.count : 0;
    if (day < since || times <= 0) continue;
    const people = Object.keys((d.people as object | undefined) ?? {});
    if (d.kind === 'error') {
      const audience = d.audience === 'student' ? 'student' : 'teacher';
      const scope = text(d.scope);
      const code = text(d.code);
      const page = text(d.page) || '/';
      const key = [audience, page, scope, code].join('|');
      const bucket = errors.get(key) ?? {
        row: {
          key,
          audience,
          scope,
          code,
          page,
          times: 0,
          people: 0,
          firstDay: day,
          lastDay: '',
          timesByDay: {},
        },
        people: new Set<string>(),
      };
      bucket.row.times += times;
      bucket.row.timesByDay[day] = (bucket.row.timesByDay[day] ?? 0) + times;
      if (day < bucket.row.firstDay) bucket.row.firstDay = day;
      if (day > bucket.row.lastDay) bucket.row.lastDay = day;
      people.forEach((p) => bucket.people.add(p));
      errors.set(key, bucket);
    } else if (d.kind === 'help-search') {
      const query = text(d.query);
      if (!query) continue;
      const bucket = searches.get(query) ?? {
        row: { query, times: 0, people: 0, lastDay: '' },
        people: new Set<string>(),
      };
      bucket.row.times += times;
      if (day > bucket.row.lastDay) bucket.row.lastDay = day;
      people.forEach((p) => bucket.people.add(p));
      searches.set(query, bucket);
    }
  }
  const finish = <T extends { people: number; times: number }>(
    buckets: Iterable<Bucket<T>>
  ): T[] =>
    [...buckets]
      .map(({ row, people }) => ({ ...row, people: people.size }))
      .sort((a, b) => b.people - a.people || b.times - a.times);
  return {
    errors: finish(errors.values()),
    searches: finish(searches.values()),
  };
}
