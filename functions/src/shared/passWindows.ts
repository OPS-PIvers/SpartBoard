export interface TimeSpan {
  from: number;
  to: number;
}

interface PassFields {
  studentAccess?: unknown;
  studentAccessFrom?: unknown;
  studentLetIn?: unknown;
  studentWorked?: unknown;
}

const num = (raw: unknown): number | null =>
  typeof raw === 'number' && Number.isFinite(raw) ? raw : null;

const entryOf = (map: unknown, uid: string): unknown =>
  typeof map === 'object' && map !== null
    ? (map as Record<string, unknown>)[uid]
    : undefined;

const recordOf = (raw: unknown): Record<string, unknown> =>
  typeof raw === 'object' && raw !== null
    ? (raw as Record<string, unknown>)
    : {};

export function unionSpans(spans: readonly TimeSpan[]): TimeSpan[] {
  const out: TimeSpan[] = [];
  for (const s of spans
    .filter((x) => x.to > x.from)
    .sort((a, b) => a.from - b.from)) {
    const last = out[out.length - 1];
    if (last && s.from <= last.to) last.to = Math.max(last.to, s.to);
    else out.push({ from: s.from, to: s.to });
  }
  return out;
}

export function studentPassWindow(
  session: PassFields,
  uid: unknown
): TimeSpan | null {
  if (typeof uid !== 'string') return null;
  const until = num(entryOf(session.studentAccess, uid));
  if (until === null) return null;
  const letIn = recordOf(entryOf(session.studentLetIn, uid));
  const from =
    num(entryOf(session.studentAccessFrom, uid)) ??
    (letIn.until === until ? num(letIn.at) : null);
  return from !== null && until > from ? { from, to: until } : null;
}

export function letInRecord(
  session: PassFields | null | undefined,
  uid: string,
  until: number,
  now: number
): { at: number; until: number } {
  const prior = recordOf(entryOf(session?.studentLetIn, uid));
  const at = num(prior.at);
  const end = num(prior.until);
  const running =
    end !== null &&
    end > now &&
    end === num(entryOf(session?.studentAccess, uid)) &&
    num(entryOf(session?.studentAccessFrom, uid)) === null;
  return { at: running && at !== null ? at : now, until };
}

export function workedWindows(session: PassFields, uid: string): TimeSpan[] {
  const raw = entryOf(session.studentWorked, uid);
  return unionSpans(
    (Array.isArray(raw) ? raw : []).flatMap((entry) => {
      const from = num(recordOf(entry).from);
      const to = num(recordOf(entry).to);
      return from !== null && to !== null ? [{ from, to }] : [];
    })
  );
}

export function workedAfterPass(
  session: PassFields,
  uid: string,
  endedAt: number
): TimeSpan[] | null {
  const pass = studentPassWindow(session, uid);
  if (!pass || pass.from >= endedAt) return null;
  return unionSpans([
    ...workedWindows(session, uid),
    { from: pass.from, to: Math.min(pass.to, endedAt) },
  ]);
}

export function studentPassWindows(
  session: PassFields,
  uid: unknown
): TimeSpan[] {
  if (typeof uid !== 'string') return [];
  const pass = studentPassWindow(session, uid);
  const letIn = recordOf(entryOf(session.studentLetIn, uid));
  const at = num(letIn.at);
  const done = num(letIn.done);
  return unionSpans([
    ...(pass ? [pass] : []),
    ...(at !== null && done !== null ? [{ from: at, to: done }] : []),
    ...workedWindows(session, uid),
  ]);
}
