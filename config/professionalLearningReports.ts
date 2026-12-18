// Professional Learning reports (docs/plans/PROFESSIONAL_LEARNING.md L28, L36): the report callables' answers and their sheet rows.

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

export interface ReportCounts {
  assigned: StatusCounts & { people: number; notStarted: number };
  /** People who took it without an assignment: from the Catalog or a path. */
  others: StatusCounts;
}

export interface ModuleReport extends ReportCounts {
  minGroup: number;
  parts: PartResults[];
}

export interface PathReport extends ReportCounts {
  /** By node id: people whose route reached its module, and those who finished it. */
  nodes: Record<string, { reached: number; finished: number }>;
  /** People who took each line, keyed by pathLineKey. */
  lines: Record<string, number>;
}

/** A map line's key in PathReport.lines: Start has an empty from. */
export const pathLineKey = (from: string | null, outlet: string | number) =>
  `${from ?? ''}|${outlet}`;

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

function parseCounts(d: Record<string, unknown>): ReportCounts {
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
  };
}

/** The module report callable's answer, with anything malformed read as zero. */
export function parseModuleReport(data: unknown): ModuleReport {
  const d = rec(data);
  return {
    ...parseCounts(d),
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

/** The path report callable's answer, with anything malformed read as zero. */
export function parsePathReport(data: unknown): PathReport {
  const d = rec(data);
  const nodes: PathReport['nodes'] = {};
  for (const [id, raw] of Object.entries(rec(d.nodes))) {
    const n = rec(raw);
    nodes[id] = { reached: count(n.reached), finished: count(n.finished) };
  }
  const lines: PathReport['lines'] = {};
  for (const [key, n] of Object.entries(rec(d.lines))) lines[key] = count(n);
  return { ...parseCounts(d), nodes, lines };
}

export type SheetCell = string | number;
export interface SheetTab {
  title: string;
  rows: SheetCell[][];
}

const statusRows = (r: ReportCounts): SheetCell[][] => [
  ['Assigned', r.assigned.people],
  ['Finished', r.assigned.finished],
  ['In progress', r.assigned.inProgress],
  ['Not started', r.assigned.notStarted],
  ['Finished without an assignment', r.others.finished],
  ['In progress without an assignment', r.others.inProgress],
];

/** The report as sheet tabs: one summary, one row per question. */
export function moduleReportSheet(
  title: string,
  report: ModuleReport
): SheetTab[] {
  const partName = (p: PartResults, i: number) => p.title || `Part ${i + 1}`;
  const summary: SheetCell[][] = [['Module', title], ...statusRows(report)];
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

/** The path report as sheet tabs: a summary, each module on the map, and each route. */
export function pathReportSheet(
  title: string,
  report: PathReport,
  modules: { title: string; reached: number; finished: number }[],
  routes: { from: string; route: string; to: string; people: number }[]
): SheetTab[] {
  return [
    { title: 'Summary', rows: [['Path', title], ...statusRows(report)] },
    {
      title: 'Modules',
      rows: [
        ['Module', 'Title', 'Reached', 'Finished'],
        ...modules.map((m, i) => [i + 1, m.title, m.reached, m.finished]),
      ],
    },
    {
      title: 'Routes',
      rows: [
        ['From', 'Route', 'To', 'People'],
        ...routes.map((r) => [r.from, r.route, r.to, r.people]),
      ],
    },
  ];
}
