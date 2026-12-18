// Professional Learning reports (docs/plans/PROFESSIONAL_LEARNING.md L28, L36): the report callables' answers and their sheet rows.
import { MANDATORY_TOPICS } from '@/config/professionalLearningModules';

/** A mandatory topic's name, as the catalog shows it. */
export const topicLabel = (id: string): string =>
  MANDATORY_TOPICS.find((t) => t.id === id)?.label ?? id;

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
  /** People who have used every attempt on a capped Part (L15). */
  stuck: number;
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
    stuck: count(d.stuck),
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
  if (report.stuck) summary.push(['Out of attempts', report.stuck]);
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

/** The first school year with Professional Learning records; mirrors functions/src/plDistrictLogic.ts. */
export const FIRST_SCHOOL_YEAR = 2026;
const JULY_FIRST_OFFSET_MS = 5 * 3600_000;

/** The school year (by its starting calendar year) a moment falls in; years start July 1. */
export function schoolYearOf(ms: number): number {
  const d = new Date(ms - JULY_FIRST_OFFSET_MS);
  return d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
}

/** "2026-27". */
export const schoolYearLabel = (year: number) =>
  `${year}-${String((year + 1) % 100).padStart(2, '0')}`;

/** The school years a district report can show, newest first. */
export function schoolYears(now: number): number[] {
  const out: number[] = [];
  for (let y = schoolYearOf(now); y >= FIRST_SCHOOL_YEAR; y -= 1) out.push(y);
  return out;
}

export interface HoursRow {
  id: string;
  name: string;
  hours: number;
  completions: number;
  people: number;
}

export interface RequiredGroup {
  id: string;
  name: string;
  assigned: number;
  finished: number;
}

export interface RequiredRow {
  id: string;
  title: string;
  kind: 'module' | 'path';
  assigned: number;
  finished: number;
  byBuilding: RequiredGroup[];
  byPosition: RequiredGroup[];
}

export interface DistrictReport {
  schoolYear: number;
  /** A building admin's report holds only their buildings' required training. */
  scope: 'district' | 'building';
  hours: { total: number; completions: number; people: number };
  byBuilding: HoursRow[];
  byPosition: HoursRow[];
  required: RequiredRow[];
  /** How many staff still need each mandatory topic (L19); null on a building admin's report. */
  topics: TopicCounts | null;
}

export interface TopicCounts {
  /** Staff who filled in a licensure profile. */
  profiles: number;
  minGroup: number;
  hidden: boolean;
  needed: { id: string; count: number }[];
}

const hoursNum = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0
    ? Math.round(v * 100) / 100
    : 0;

const named = (r: Record<string, unknown>) => ({
  id: text(r.id),
  name: text(r.name),
});

const groups = (v: unknown): RequiredGroup[] =>
  list(v).map((raw) => {
    const g = rec(raw);
    return {
      ...named(g),
      assigned: count(g.assigned),
      finished: count(g.finished),
    };
  });

const hoursRows = (v: unknown): HoursRow[] =>
  list(v).map((raw) => {
    const r = rec(raw);
    return {
      ...named(r),
      hours: hoursNum(r.hours),
      completions: count(r.completions),
      people: count(r.people),
    };
  });

/** The district report callable's answer, with anything malformed read as zero. */
export function parseDistrictReport(data: unknown): DistrictReport {
  const d = rec(data);
  const h = rec(d.hours);
  return {
    schoolYear: count(d.schoolYear) || FIRST_SCHOOL_YEAR,
    scope: d.scope === 'building' ? 'building' : 'district',
    hours: {
      total: hoursNum(h.total),
      completions: count(h.completions),
      people: count(h.people),
    },
    byBuilding: hoursRows(d.byBuilding),
    byPosition: hoursRows(d.byPosition),
    required: list(d.required).map((raw) => {
      const r = rec(raw);
      return {
        id: text(r.id),
        title: text(r.title),
        kind: r.kind === 'path' ? 'path' : 'module',
        assigned: count(r.assigned),
        finished: count(r.finished),
        byBuilding: groups(r.byBuilding),
        byPosition: groups(r.byPosition),
      };
    }),
    topics: parseTopics(d.topics),
  };
}

function parseTopics(v: unknown): TopicCounts | null {
  if (!v || typeof v !== 'object') return null;
  const t = rec(v);
  return {
    profiles: count(t.profiles),
    minGroup: count(t.minGroup),
    hidden: t.hidden === true,
    needed: list(t.needed).map((raw) => {
      const n = rec(raw);
      return { id: text(n.id), count: count(n.count) };
    }),
  };
}

/** The district report as sheet tabs; every row is a count, never a person. */
export function districtReportSheet(report: DistrictReport): SheetTab[] {
  const title = (r: RequiredRow) =>
    r.title || (r.kind === 'path' ? 'Untitled path' : 'Untitled module');
  const hoursTab = (name: string, label: string, rows: HoursRow[]) => ({
    title: name,
    rows: [
      [label, 'Hours', 'Completions', 'People'],
      ...rows.map((r) => [r.name, r.hours, r.completions, r.people]),
    ],
  });
  const requiredTab = (
    name: string,
    label: string,
    pick: (r: RequiredRow) => RequiredGroup[]
  ) => ({
    title: name,
    rows: [
      ['Training', label, 'Assigned', 'Finished'],
      ...report.required.flatMap((r) =>
        pick(r).map((g) => [title(r), g.name, g.assigned, g.finished])
      ),
    ],
  });
  const year = ['School year', schoolYearLabel(report.schoolYear)];
  const hours =
    report.scope === 'building'
      ? [{ title: 'Summary', rows: [year] }]
      : [
          {
            title: 'Summary',
            rows: [
              year,
              ['Hours', report.hours.total],
              ['Completions', report.hours.completions],
              ['People', report.hours.people],
            ],
          },
          hoursTab('Hours by building', 'Building', report.byBuilding),
          hoursTab('Hours by position', 'Position', report.byPosition),
        ];
  return [
    ...hours,
    {
      title: 'Required training',
      rows: [
        ['Training', 'Type', 'Assigned', 'Finished'],
        ...report.required.map((r) => [
          title(r),
          r.kind === 'path' ? 'Path' : 'Module',
          r.assigned,
          r.finished,
        ]),
      ],
    },
    requiredTab('Required by building', 'Building', (r) => r.byBuilding),
    requiredTab('Required by position', 'Position', (r) => r.byPosition),
    ...(report.topics && !report.topics.hidden
      ? [
          {
            title: 'Mandatory topics',
            rows: [
              ['Topic', 'Staff who still need it'],
              ...report.topics.needed.map((n) => [topicLabel(n.id), n.count]),
              ['Staff with license details', report.topics.profiles],
            ],
          },
        ]
      : []),
  ];
}
