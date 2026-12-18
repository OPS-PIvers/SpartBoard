// Professional Learning reports (docs/plans/PROFESSIONAL_LEARNING.md L28, L36): plModuleReportV1's answer and its sheet rows.

export interface StatusCounts {
  finished: number;
  inProgress: number;
}

/** One scored Part's group results; hidden until minGroup people finish. */
export interface PartResults {
  partId: string;
  title: string;
  kind: string;
  hidden: boolean;
  finished: number;
  average: number | null;
  bands: { label: string; count: number }[];
  questions: { number: number; text: string; percentCorrect: number | null }[];
}

export interface ModuleReport {
  assigned: StatusCounts & { people: number; notStarted: number };
  /** People who took it without an assignment: from the Catalog or a path. */
  others: StatusCounts;
  minGroup: number;
  parts: PartResults[];
}

const rec = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? { ...v } : {};
const count = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0;
const pct = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v)
    ? Math.min(100, Math.max(0, Math.round(v)))
    : null;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown): string =>
  typeof v === 'string' || typeof v === 'number' ? String(v) : '';

/** The callable's answer, with anything malformed read as zero. */
export function parseModuleReport(data: unknown): ModuleReport {
  const d = rec(data);
  const a = rec(d.assigned);
  const o = rec(d.others);
  return {
    assigned: {
      people: count(a.people),
      finished: count(a.finished),
      inProgress: count(a.inProgress),
      notStarted: count(a.notStarted),
    },
    others: { finished: count(o.finished), inProgress: count(o.inProgress) },
    minGroup: count(d.minGroup) || 5,
    parts: list(d.parts).map((raw, i) => {
      const p = rec(raw);
      return {
        partId: typeof p.partId === 'string' ? p.partId : String(i),
        title: typeof p.title === 'string' ? p.title : '',
        kind: typeof p.kind === 'string' ? p.kind : '',
        hidden: p.hidden === true,
        finished: count(p.finished),
        average: pct(p.average),
        bands: list(p.bands).map((b) => ({
          label: text(rec(b).label),
          count: count(rec(b).count),
        })),
        questions: list(p.questions).map((q, j) => ({
          number: count(rec(q).number) || j + 1,
          text: text(rec(q).text),
          percentCorrect: pct(rec(q).percentCorrect),
        })),
      };
    }),
  };
}

export type SheetCell = string | number;

/** The report as sheet tabs: one summary, one row per question. */
export function moduleReportSheet(
  title: string,
  report: ModuleReport
): { title: string; rows: SheetCell[][] }[] {
  const partName = (p: PartResults, i: number) => p.title || `Part ${i + 1}`;
  const summary: SheetCell[][] = [
    ['Module', title],
    ['Assigned', report.assigned.people],
    ['Finished', report.assigned.finished],
    ['In progress', report.assigned.inProgress],
    ['Not started', report.assigned.notStarted],
    ['Finished without an assignment', report.others.finished],
    ['In progress without an assignment', report.others.inProgress],
  ];
  for (const [i, p] of report.parts.entries()) {
    summary.push(
      p.hidden
        ? [
            `${partName(p, i)} average`,
            `Shown once ${report.minGroup} people finish`,
          ]
        : [`${partName(p, i)} average`, p.average ?? '']
    );
  }
  const questions: SheetCell[][] = [
    ['Part', 'Question', 'Text', 'Percent correct'],
  ];
  for (const [i, p] of report.parts.entries()) {
    for (const q of p.questions) {
      questions.push([
        partName(p, i),
        q.number,
        q.text,
        q.percentCorrect ?? '',
      ]);
    }
  }
  return [
    { title: 'Summary', rows: summary },
    ...(questions.length > 1 ? [{ title: 'Questions', rows: questions }] : []),
  ];
}
