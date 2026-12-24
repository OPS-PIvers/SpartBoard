// ---- shared body ----
export type GradebookKind =
  | 'quiz'
  | 'video-activity'
  | 'guided-learning'
  | 'flashcards'
  | 'projects'
  | 'mini-app'
  | 'activity-wall'
  | 'writing';

export const GRADEBOOK_KINDS: readonly GradebookKind[] = [
  'quiz',
  'video-activity',
  'guided-learning',
  'flashcards',
  'projects',
  'mini-app',
  'activity-wall',
  'writing',
];

export const COMPLETION_ONLY_KINDS: readonly GradebookKind[] = [
  'mini-app',
  'activity-wall',
];

export const GRADEBOOK_SESSION_COLLECTIONS: Record<GradebookKind, string> = {
  quiz: 'quiz_sessions',
  'video-activity': 'video_activity_sessions',
  'guided-learning': 'guided_learning_sessions',
  flashcards: 'flashcard_sessions',
  projects: 'project_runs',
  'mini-app': 'mini_app_sessions',
  'activity-wall': 'activity_wall_sessions',
  writing: 'writing_assignment_sessions',
};

export type GradeState = 'scored' | 'awaiting-grade' | 'not-attempted';

export type AttemptPolicy = 'latest' | 'highest' | 'average';

export type ProficiencyMethod = 'mean' | 'recent' | 'highest' | 'decaying';

export type TargetKind = 'standard' | 'plc' | 'personal';

export interface GradebookTargetTag {
  id: string;
  kind: TargetKind;
  ownerId?: string;
  code?: string;
  label: string;
  standardIds?: string[];
  parentId?: string;
}

export interface GradeAttempt {
  at: number;
  points: number | null;
  max: number | null;
  state: GradeState;
}

export interface TargetEvidence {
  targetId: string;
  kind: TargetKind;
  code?: string;
  label?: string;
  standardIds?: string[];
  parentId?: string;
  earned: number;
  possible: number;
}

export interface SessionClass {
  rosterId: string | null;
  dueAt: number | null;
  closeAt: number | null;
  students: string[];
  unconfirmed?: string[];
}

export interface SessionStudent {
  classId?: string;
  excluded?: true;
  onPaper?: true;
  dueAt?: number;
  extendedTo?: number;
  max?: number;
}

export interface SessionAssignees {
  individual: boolean;
  limitedClassIds: string[];
  complete: boolean;
  paper: boolean;
  classes: Record<string, SessionClass>;
  students: Record<string, SessionStudent>;
}

export interface GradeIndexRow {
  kind: GradebookKind;
  sessionId: string;
  studentUid: string;
  ownerUid: string;
  editorUids: string[];
  rosterIds: string[];
  classIds: string[];
  title: string;
  studentTitle?: string;
  rawPct: number | null;
  points: number | null;
  max: number | null;
  state: GradeState;
  submittedAt: number | null;
  dueAt: number | null;
  openAt: number | null;
  closeAt: number | null;
  createdAt: number;
  attempts: GradeAttempt[];
  targetEvidence: TargetEvidence[];
  published: boolean;
  assigned: boolean;
  gradedBy?: 'server' | 'app';
  excused?: true;
  onPaper?: true;
  unopened?: true;
  classId?: string | null;
  rosterId?: string | null;
  missedAt?: number;
  extendedTo?: number;
  assignees?: SessionAssignees;
  updatedAt: number;
}

export interface GradebookOverride {
  points: number;
  at: number;
}

export interface GradebookComment {
  text: string;
  shared: boolean;
  at: number;
}

export interface GradebookMark {
  kind: GradebookKind;
  sessionId: string;
  studentUid: string;
  ownerUid: string;
  editorUids: string[];
  rosterIds: string[];
  override: GradebookOverride | null;
  comment: GradebookComment | null;
  flags: string[];
  suppressedAuto: string[];
  publishOverride: 'published' | 'unpublished' | null;
  updatedAt: number;
}

export type GradebookHistoryField =
  'override' | 'comment' | 'flags' | 'publish' | 'fill';

export interface GradebookHistoryEntry {
  ownerUid: string;
  byUid: string;
  at: number;
  field: GradebookHistoryField;
  before: unknown;
  after: unknown;
  batchId: string | null;
}

export interface GradebookColumnConfig {
  kind: GradebookKind;
  sessionId: string;
  ownerUid: string;
  editorUids: string[];
  category: string | null;
  countsTowardOverall: boolean;
  maxPointsOverride: number | null;
  attemptPolicy: AttemptPolicy;
  targets: GradebookTargetTag[];
  hiddenInRosterIds: string[];
  updatedAt: number;
}

export type FlagVisibility = 'off' | 'teacher' | 'students';

export type BuiltInFlagId = 'missing' | 'excused' | 'late';

export const ON_TIME_CUSHION_MS = 60 * 1000;

export type FlagValueMode = 'score' | 'deduct';

export interface GradebookFlagDef {
  id: string;
  name: string;
  key: string;
  color: string;
  value: number | 'excluded' | null;
  mode?: FlagValueMode;
  removeWhenScored?: boolean;
  visibility: FlagVisibility;
  builtIn: boolean;
}

export interface GradebookCategory {
  id: string;
  name: string;
  weight: number;
}

export type ScaleColor =
  'emerald' | 'teal' | 'sky' | 'blue' | 'amber' | 'orange' | 'rose' | 'slate';

export const SCALE_COLORS: readonly ScaleColor[] = [
  'emerald',
  'teal',
  'sky',
  'blue',
  'amber',
  'orange',
  'rose',
  'slate',
];

export interface ScaleLevel {
  name: string;
  min: number;
  color: ScaleColor;
}

export interface ProficiencyScale {
  levels: ScaleLevel[];
}

export interface LegacyScaleFields {
  proficient: number;
  approaching: number;
  levelNames: [string, string, string];
}

export const MIN_SCALE_LEVELS = 2;
export const MAX_SCALE_LEVELS = 6;

export type GradebookScaleChoice =
  | { source: 'district' }
  | { source: 'plc'; plcId: string }
  | { source: 'custom'; scale: ProficiencyScale };

export interface StudentVisibility {
  scores: boolean;
  flags: boolean;
  comments: boolean;
  standards: boolean;
}

export interface GradebookSettingsBody {
  name: string;
  flags: GradebookFlagDef[];
  categoriesEnabled: boolean;
  categories: GradebookCategory[];
  scale: GradebookScaleChoice;
  method: ProficiencyMethod;
  studentVisibility: StudentVisibility;
  autoFlags: boolean;
}

export const DEFAULT_DECAY_WEIGHT = 0.65;

export const DEFAULT_PROFICIENCY_SCALE: ProficiencyScale = {
  levels: [
    { name: 'Proficient', min: 80, color: 'emerald' },
    { name: 'Approaching', min: 60, color: 'amber' },
    { name: 'Beginning', min: 0, color: 'rose' },
  ],
};

export const DEFAULT_GRADEBOOK_FLAGS: GradebookFlagDef[] = [
  {
    id: 'missing',
    name: 'Missing',
    key: 'M',
    color: 'rose',
    value: 0,
    removeWhenScored: true,
    visibility: 'students',
    builtIn: true,
  },
  {
    id: 'excused',
    name: 'Excused',
    key: 'X',
    color: 'slate',
    value: 'excluded',
    visibility: 'students',
    builtIn: true,
  },
  {
    id: 'late',
    name: 'Late',
    key: 'L',
    color: 'amber',
    value: null,
    mode: 'deduct',
    visibility: 'teacher',
    builtIn: true,
  },
  {
    id: 'incomplete',
    name: 'Incomplete',
    key: 'I',
    color: 'orange',
    value: null,
    visibility: 'teacher',
    builtIn: false,
  },
  {
    id: 'absent',
    name: 'Absent',
    key: 'A',
    color: 'sky',
    value: null,
    visibility: 'teacher',
    builtIn: false,
  },
];

export const DEFAULT_GRADEBOOK_CATEGORIES: GradebookCategory[] = [
  { id: 'achievement', name: 'Academic Achievement', weight: 60 },
  { id: 'practice', name: 'Academic Practice', weight: 40 },
];

export const DEFAULT_GRADEBOOK_SETTINGS: GradebookSettingsBody = {
  name: 'My settings',
  flags: DEFAULT_GRADEBOOK_FLAGS,
  categoriesEnabled: false,
  categories: DEFAULT_GRADEBOOK_CATEGORIES,
  scale: { source: 'district' },
  method: 'decaying',
  studentVisibility: {
    scores: true,
    flags: true,
    comments: true,
    standards: false,
  },
  autoFlags: true,
};

export const DEFAULT_ATTEMPT_POLICY: AttemptPolicy = 'latest';

export function gradebookDocId(sessionId: string, studentUid: string): string {
  return `${sessionId}__${studentUid}`;
}

export function isCompletionOnly(kind: GradebookKind): boolean {
  return COMPLETION_ONLY_KINDS.includes(kind);
}

export function isScoredMiniAppRow(row: GradeIndexRow | null): boolean {
  return (
    row?.kind === 'mini-app' &&
    row.gradedBy !== undefined &&
    ((row.max !== null && row.max > 0) ||
      (row.gradedBy === 'app' && row.state === 'awaiting-grade'))
  );
}

export function isSessionRow(row: GradeIndexRow): boolean {
  return row.studentUid === '';
}

export interface UnopenedRow extends GradeIndexRow {
  classId: string | null;
  rosterId: string | null;
}

export interface UnopenedContext {
  mark?: Pick<GradebookMark, 'override' | 'rosterIds'> | null;
  scoredMax?: number | null;
}

export function unopenedRow(
  session: GradeIndexRow | null | undefined,
  studentUid: string,
  ctx: UnopenedContext = {}
): UnopenedRow | null {
  const assignees = session?.assignees;
  if (!session || !assignees || !studentUid) return null;
  const { assignees: _a, missedAt: _m, ...rest } = session;
  void _a;
  void _m;
  const own = assignees.students[studentUid] as SessionStudent | undefined;
  const classIds = Object.keys(assignees.classes);
  const override = ctx.mark?.override ? ctx.mark : null;
  const classId =
    own?.classId ??
    classIds.find((id) =>
      assignees.classes[id].students.includes(studentUid)
    ) ??
    classIds.find((id) =>
      override?.rosterIds.includes(assignees.classes[id].rosterId ?? '')
    ) ??
    null;
  const inClass =
    classId !== null &&
    !!assignees.classes[classId]?.students.includes(studentUid);
  if (
    !own &&
    !inClass &&
    !override &&
    !assignees.individual &&
    !assignees.complete
  )
    return null;
  const listed = !!own && !own.excluded;
  const wholeClass =
    inClass &&
    !assignees.individual &&
    !(classId !== null && assignees.limitedClassIds.includes(classId));
  const assigned = listed || (wholeClass && !own?.excluded);
  const cls = classId !== null ? assignees.classes[classId] : undefined;
  const max = own?.max ?? session.max ?? ctx.scoredMax ?? null;
  return {
    ...rest,
    studentUid,
    classId,
    rosterId:
      cls?.rosterId ??
      (session.rosterIds.length === 1 ? session.rosterIds[0] : null),
    rawPct: null,
    points: null,
    max,
    state: 'not-attempted',
    submittedAt: null,
    dueAt: own?.dueAt ?? cls?.dueAt ?? session.dueAt,
    closeAt: cls ? cls.closeAt : session.closeAt,
    attempts: [],
    targetEvidence: [],
    assigned: assigned || !!override,
    unopened: true,
    ...(session.kind === 'mini-app' && ctx.scoredMax
      ? { gradedBy: 'server' as const }
      : {}),
    ...(assignees.paper || own?.onPaper ? { onPaper: true as const } : {}),
    ...(own?.extendedTo !== undefined ? { extendedTo: own.extendedTo } : {}),
  };
}

export function sessionStudentUids(session: GradeIndexRow): string[] {
  const a = session.assignees;
  if (!a) return [];
  return [
    ...new Set([
      ...Object.keys(a.students),
      ...Object.values(a.classes).flatMap((c) => c.students),
    ]),
  ];
}

export function missingAfter(
  row: Pick<GradeIndexRow, 'dueAt' | 'closeAt' | 'extendedTo'>
): number | null {
  const deadline =
    row.dueAt !== null ? row.dueAt + ON_TIME_CUSHION_MS : row.closeAt;
  if (deadline === null) return null;
  return Math.max(deadline, row.extendedTo ?? deadline);
}

export function showsUnopened<T extends GradeIndexRow>(
  row: T | null,
  mark: GradebookMark | null,
  now: number
): row is T {
  const deadline = row && missingAfter(row);
  return !!row && (mark !== null || (deadline !== null && now > deadline));
}

export const studentTitleOf = (
  row: Pick<GradeIndexRow, 'title' | 'studentTitle'>
): string => row.studentTitle ?? row.title;

export function standingRow<T extends GradeIndexRow>(row: T): T {
  if (row.state !== 'not-attempted' || row.submittedAt !== null) return row;
  const last = row.attempts[row.attempts.length - 1] as
    GradeAttempt | undefined;
  if (!last) return row;
  return {
    ...row,
    state: last.state,
    points: last.points,
    max: last.max ?? row.max,
    submittedAt: last.at || null,
  };
}

export interface ActiveFlag {
  id: string;
  auto: boolean;
}

export function activeFlags(
  row: GradeIndexRow | null,
  mark: GradebookMark | null,
  flagDefs: GradebookFlagDef[],
  autoFlagsOn: boolean,
  now: number
): ActiveFlag[] {
  const on = new Set(
    flagDefs.filter((f) => f.visibility !== 'off').map((f) => f.id)
  );
  const out: ActiveFlag[] = [];
  const seen = new Set<string>();
  for (const id of mark?.flags ?? []) {
    if (on.has(id) && !seen.has(id)) {
      out.push({ id, auto: false });
      seen.add(id);
    }
  }
  if (row?.excused && on.has('excused') && !seen.has('excused')) {
    out.push({ id: 'excused', auto: true });
    seen.add('excused');
  }
  if (!autoFlagsOn || !row || !row.assigned || row.onPaper) return out;
  const suppressed = new Set(mark?.suppressedAuto ?? []);
  const addAuto = (id: BuiltInFlagId): void => {
    if (on.has(id) && !seen.has(id) && !suppressed.has(id)) {
      out.push({ id, auto: true });
      seen.add(id);
    }
  };
  if (
    row.submittedAt !== null &&
    row.dueAt !== null &&
    row.submittedAt > row.dueAt + ON_TIME_CUSHION_MS
  ) {
    addAuto('late');
  }
  const deadline = missingAfter(row);
  if (row.submittedAt === null && deadline !== null && now > deadline) {
    addAuto('missing');
  }
  return out;
}

export type FinalScoreStatus =
  'scored' | 'excluded' | 'awaiting' | 'empty' | 'complete' | 'not-assigned';

export interface FinalScore {
  status: FinalScoreStatus;
  points: number | null;
  max: number | null;
  pct: number | null;
  source: 'raw' | 'override' | 'flag' | null;
  flagId: string | null;
  rawPoints: number | null;
  flags: ActiveFlag[];
  counts: boolean;
}

export interface ResolveContext {
  flagDefs: GradebookFlagDef[];
  autoFlags: boolean;
  now: number;
}

function pctOf(points: number | null, max: number | null): number | null {
  if (points === null || max === null || max <= 0) return null;
  return (points / max) * 100;
}

export function policyPoints(
  row: GradeIndexRow,
  policy: AttemptPolicy
): number | null {
  const scored = row.attempts.filter(
    (a) =>
      a.state === 'scored' && a.points !== null && a.max !== null && a.max > 0
  );
  if (policy === 'latest' || scored.length === 0 || row.max === null) {
    return row.points;
  }
  const pcts = scored.map((a) => (a.points as number) / (a.max as number));
  const frac =
    policy === 'highest'
      ? Math.max(...pcts)
      : pcts.reduce((s, p) => s + p, 0) / pcts.length;
  return frac * row.max;
}

export function resolveFinalScore(
  row: GradeIndexRow | null,
  mark: GradebookMark | null,
  column: GradebookColumnConfig | null,
  ctx: ResolveContext
): FinalScore {
  const raw = row && standingRow(row);
  const kind = raw?.kind ?? column?.kind ?? mark?.kind;
  const max = column?.maxPointsOverride ?? raw?.max ?? null;
  const policy = column?.attemptPolicy ?? DEFAULT_ATTEMPT_POLICY;
  const computed =
    raw && raw.state === 'scored' ? policyPoints(raw, policy) : null;
  const rawPoints =
    computed !== null && raw?.max && max !== null && max !== raw.max
      ? (computed / raw.max) * max
      : computed;
  const scored = !!mark?.override || rawPoints !== null;
  const defs = new Map(ctx.flagDefs.map((f) => [f.id, f]));
  const flags = activeFlags(
    raw,
    mark,
    ctx.flagDefs,
    ctx.autoFlags,
    ctx.now
  ).filter((f) => !(scored && defs.get(f.id)?.removeWhenScored));
  const base: FinalScore = {
    status: 'empty',
    points: null,
    max: null,
    pct: null,
    source: null,
    flagId: null,
    rawPoints: null,
    flags,
    counts: false,
  };
  if (raw && !raw.assigned) return { ...base, status: 'not-assigned' };
  if (kind && isCompletionOnly(kind) && !isScoredMiniAppRow(raw)) {
    const done = raw !== null && raw.submittedAt !== null;
    return { ...base, status: done ? 'complete' : 'empty' };
  }
  const flagDefsOn = flags
    .map((f) => defs.get(f.id))
    .filter((f): f is GradebookFlagDef => f !== undefined);
  if (flagDefsOn.some((f) => f.value === 'excluded')) {
    return { ...base, status: 'excluded' };
  }
  const earned = mark?.override ? mark.override.points : rawPoints;
  if (earned !== null) {
    const deduct = flagDefsOn.reduce(
      (sum, f) =>
        f.mode === 'deduct' && typeof f.value === 'number'
          ? sum + f.value
          : sum,
      0
    );
    const points =
      deduct > 0 && max !== null && max > 0
        ? Math.max(0, earned - (deduct / 100) * max)
        : earned;
    return {
      ...base,
      status: 'scored',
      points,
      max,
      pct: pctOf(points, max),
      source: mark?.override ? 'override' : 'raw',
      rawPoints,
      counts: max !== null && max > 0,
    };
  }
  if (raw?.state === 'awaiting-grade') return { ...base, status: 'awaiting' };
  let lowest: GradebookFlagDef | null = null;
  for (const f of flagDefsOn) {
    if (typeof f.value !== 'number' || f.mode === 'deduct') continue;
    if (!lowest || f.value < (lowest.value as number)) lowest = f;
  }
  if (lowest && max !== null && max > 0) {
    const points = ((lowest.value as number) / 100) * max;
    return {
      ...base,
      status: 'scored',
      points,
      max,
      pct: lowest.value as number,
      source: 'flag',
      flagId: lowest.id,
      counts: true,
    };
  }
  return base;
}

export function flagsRemovedByScore(
  mark: Pick<GradebookMark, 'flags'>,
  flagDefs: GradebookFlagDef[]
): string[] {
  const ids = new Set(
    flagDefs.filter((f) => f.removeWhenScored).map((f) => f.id)
  );
  return mark.flags.filter((id) => ids.has(id));
}

export interface OverallCell {
  final: FinalScore;
  category: string | null;
  countsTowardOverall: boolean;
}

export interface OverallResult {
  pct: number | null;
  points: number;
  max: number;
}

export function computeOverall(
  cells: OverallCell[],
  categoriesEnabled: boolean,
  categories: GradebookCategory[]
): OverallResult {
  const counted = cells.filter(
    (c) =>
      c.countsTowardOverall &&
      c.final.counts &&
      c.final.points !== null &&
      c.final.max !== null
  );
  let points = 0;
  let max = 0;
  for (const c of counted) {
    points += c.final.points as number;
    max += c.final.max as number;
  }
  if (!categoriesEnabled || categories.length === 0) {
    return { pct: max > 0 ? (points / max) * 100 : null, points, max };
  }
  const firstId = categories[0].id;
  const known = new Set(categories.map((c) => c.id));
  const sums = new Map<string, { p: number; m: number }>();
  for (const c of counted) {
    const id = c.category && known.has(c.category) ? c.category : firstId;
    const s = sums.get(id) ?? { p: 0, m: 0 };
    s.p += c.final.points as number;
    s.m += c.final.max as number;
    sums.set(id, s);
  }
  let weighted = 0;
  let weightTotal = 0;
  for (const cat of categories) {
    const s = sums.get(cat.id);
    if (!s || s.m <= 0 || cat.weight <= 0) continue;
    weighted += (s.p / s.m) * cat.weight;
    weightTotal += cat.weight;
  }
  return {
    pct: weightTotal > 0 ? (weighted / weightTotal) * 100 : null,
    points,
    max,
  };
}

export interface EvidencePoint {
  targetId: string;
  pct: number;
  at: number;
}

export function evidenceForCell(
  row: GradeIndexRow | null,
  final: FinalScore,
  column: GradebookColumnConfig | null
): EvidencePoint[] {
  if (!row || final.status !== 'scored' || final.source === 'flag') return [];
  const at = row.submittedAt ?? row.updatedAt;
  const out: EvidencePoint[] = [];
  if (final.source === 'raw') {
    for (const e of row.targetEvidence) {
      if (e.possible > 0) {
        out.push({
          targetId: e.targetId,
          pct: (e.earned / e.possible) * 100,
          at,
        });
      }
    }
  }
  if (final.pct !== null) {
    for (const t of column?.targets ?? []) {
      out.push({ targetId: t.id, pct: final.pct, at });
    }
  }
  return out;
}

export function combineEvidence(
  points: { pct: number; at: number }[],
  method: ProficiencyMethod,
  decayWeight: number = DEFAULT_DECAY_WEIGHT
): number | null {
  if (points.length === 0) return null;
  const sorted = [...points].sort((a, b) => a.at - b.at);
  switch (method) {
    case 'mean':
      return sorted.reduce((s, p) => s + p.pct, 0) / sorted.length;
    case 'recent':
      return sorted[sorted.length - 1].pct;
    case 'highest':
      return Math.max(...sorted.map((p) => p.pct));
    case 'decaying': {
      let v = sorted[0].pct;
      for (let i = 1; i < sorted.length; i++) {
        v = decayWeight * sorted[i].pct + (1 - decayWeight) * v;
      }
      return v;
    }
  }
}

export type ProficiencyLevel = number;

export function proficiencyLevel(
  pct: number | null,
  scale: ProficiencyScale
): ProficiencyLevel | null {
  if (pct === null) return null;
  const i = scale.levels.findIndex((l) => pct >= l.min);
  return i === -1 ? scale.levels.length - 1 : i;
}

export const topCutoff = (scale: ProficiencyScale): number =>
  scale.levels[0]?.min ?? 0;

const roundPct = (v: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, Math.round(v)));

export function normalizeScale(scale: ProficiencyScale): ProficiencyScale {
  const levels = scale.levels.slice(0, MAX_SCALE_LEVELS);
  if (levels.length < MIN_SCALE_LEVELS) return DEFAULT_PROFICIENCY_SCALE;
  const n = levels.length;
  const out: ScaleLevel[] = [];
  for (let i = 0; i < n; i++) {
    const l = levels[i];
    const fallback = DEFAULT_PROFICIENCY_SCALE.levels[Math.min(i, 2)];
    const hi = i === 0 ? 100 : out[i - 1].min - 1;
    const min =
      i === n - 1
        ? 0
        : roundPct(Number.isFinite(l.min) ? l.min : 0, n - 1 - i, hi);
    out.push({
      name: (typeof l.name === 'string' && l.name.trim()) || fallback.name,
      min,
      color: SCALE_COLORS.includes(l.color) ? l.color : fallback.color,
    });
  }
  return { levels: out };
}

export function parseScale(raw: unknown): ProficiencyScale | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (Array.isArray(r.levels) && r.levels.length >= MIN_SCALE_LEVELS) {
    return normalizeScale({
      levels: r.levels.map((l) => {
        const x = (typeof l === 'object' && l !== null ? l : {}) as Record<
          string,
          unknown
        >;
        return {
          name: typeof x.name === 'string' ? x.name : '',
          min: typeof x.min === 'number' ? x.min : 0,
          color: x.color as ScaleColor,
        };
      }),
    });
  }
  const d = DEFAULT_PROFICIENCY_SCALE.levels;
  const top = typeof r.proficient === 'number' ? r.proficient : null;
  const mid = typeof r.approaching === 'number' ? r.approaching : null;
  if (top === null && mid === null) return null;
  const names =
    Array.isArray(r.levelNames) &&
    r.levelNames.length === 3 &&
    r.levelNames.every((n) => typeof n === 'string')
      ? r.levelNames
      : d.map((l) => l.name);
  return normalizeScale({
    levels: [top ?? d[0].min, mid ?? d[1].min, 0].map((min, i) => ({
      name: names[i],
      min,
      color: d[i].color,
    })),
  });
}

export function storedScale(
  scale: ProficiencyScale
): ProficiencyScale & LegacyScaleFields {
  const levels = scale.levels.map((l) => ({ ...l }));
  const n = levels.length;
  const top = levels[0];
  const bottom = levels[n - 1];
  const mid = n >= 3 ? levels[1] : top;
  return {
    levels,
    proficient: top.min,
    approaching: n >= 3 ? mid.min : Math.max(0, top.min - 1),
    levelNames: [top.name, mid.name, bottom.name],
  };
}

export interface CourseProficiency {
  scale: GradebookScaleChoice;
  method: ProficiencyMethod;
  updatedAt: number;
}

const PROFICIENCY_METHODS: readonly ProficiencyMethod[] = [
  'mean',
  'recent',
  'highest',
  'decaying',
];

export function parseCourseProficiency(raw: unknown): CourseProficiency | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const method = PROFICIENCY_METHODS.find((m) => m === r.method);
  const s = r.scale as Record<string, unknown> | null | undefined;
  if (!method || typeof s !== 'object' || s === null) return null;
  let scale: GradebookScaleChoice | null = null;
  if (s.source === 'district') scale = { source: 'district' };
  else if (
    s.source === 'plc' &&
    typeof s.plcId === 'string' &&
    s.plcId.length > 0 &&
    !s.plcId.includes('/')
  )
    scale = { source: 'plc', plcId: s.plcId };
  else if (s.source === 'custom') {
    const custom = parseScale(s.scale);
    if (custom) scale = { source: 'custom', scale: custom };
  }
  if (!scale) return null;
  const updatedAt = typeof r.updatedAt === 'number' ? r.updatedAt : 0;
  return { scale, method, updatedAt };
}

export function withCourseProficiency<
  T extends { scale: GradebookScaleChoice; method: ProficiencyMethod },
>(body: T, course: CourseProficiency | null): T {
  return course
    ? { ...body, scale: course.scale, method: course.method }
    : body;
}

export function resolveScale(
  choice: GradebookScaleChoice,
  district: ProficiencyScale,
  plcCutoffs: { proficient: number; approaching: number } | null
): ProficiencyScale {
  if (choice.source === 'custom') return parseScale(choice.scale) ?? district;
  if (choice.source === 'plc' && plcCutoffs) {
    const levels = district.levels.map((l) => ({ ...l }));
    levels[0].min = plcCutoffs.proficient;
    if (levels.length >= 3) levels[1].min = plcCutoffs.approaching;
    return normalizeScale({ levels });
  }
  return district;
}

export function isPublishedFor(
  row: GradeIndexRow,
  mark: GradebookMark | null
): boolean {
  if (mark?.publishOverride === 'published') return true;
  if (mark?.publishOverride === 'unpublished') return false;
  return row.published;
}

export interface StudentGradeFlag {
  id: string;
  name: string;
  key: string;
  color: string;
}

export interface StudentGradeEntry {
  kind: GradebookKind;
  title: string;
  dueAt: number | null;
  status: FinalScoreStatus | 'hidden';
  points: number | null;
  max: number | null;
  pct: number | null;
  flags: StudentGradeFlag[];
  comment: string | null;
}

export interface StudentStandardEntry {
  targetId: string;
  code?: string;
  label?: string;
  pct: number;
  level: ProficiencyLevel;
  evidence: StudentStandardEvidence[];
}

export interface StudentStandardEvidence {
  sessionId: string;
  pct: number;
  at: number;
}

export interface StudentStandardInput {
  row: GradeIndexRow;
  mark: GradebookMark | null;
  column: GradebookColumnConfig | null;
}

export function buildStudentStandards(
  inputs: StudentStandardInput[],
  settings: GradebookSettingsBody,
  scale: ProficiencyScale,
  now: number
): StudentStandardEntry[] {
  const byTarget = new Map<string, StudentStandardEvidence[]>();
  const names = new Map<string, { code?: string; label?: string }>();
  for (const { row, mark, column } of inputs) {
    for (const e of row.targetEvidence) {
      if (e.label && !names.has(e.targetId))
        names.set(e.targetId, { code: e.code, label: e.label });
    }
    for (const t of column?.targets ?? []) {
      if (!names.has(t.id)) names.set(t.id, { code: t.code, label: t.label });
    }
    if (!row.assigned || !isPublishedFor(row, mark)) continue;
    const final = resolveFinalScore(row, mark, column, {
      flagDefs: settings.flags,
      autoFlags: settings.autoFlags,
      now,
    });
    for (const e of evidenceForCell(row, final, column)) {
      const list = byTarget.get(e.targetId) ?? [];
      list.push({ sessionId: row.sessionId, pct: e.pct, at: e.at });
      byTarget.set(e.targetId, list);
    }
  }
  const out: StudentStandardEntry[] = [];
  for (const [targetId, points] of byTarget) {
    const pct = combineEvidence(points, settings.method);
    const level = proficiencyLevel(pct, scale);
    if (pct === null || level === null) continue;
    const name = names.get(targetId);
    out.push({
      targetId,
      ...(name?.code ? { code: name.code } : {}),
      ...(name?.label ? { label: name.label } : {}),
      pct: Math.round(pct * 100) / 100,
      level,
      evidence: points
        .map((p) => ({ ...p, pct: Math.round(p.pct * 100) / 100 }))
        .sort((a, b) => a.at - b.at),
    });
  }
  return out.sort((a, b) => (a.targetId < b.targetId ? -1 : 1));
}

export interface StudentGradesDoc {
  studentUid: string;
  classId: string;
  ownerUid: string;
  entries: Record<string, StudentGradeEntry>;
  standards: StudentStandardEntry[] | null;
  levelNames: [string, string, string];
  levels?: ScaleLevel[];
  cutoffs?: { proficient: number; approaching: number };
  updatedAt: number;
}

export function buildStudentGradeEntry(
  row: GradeIndexRow,
  mark: GradebookMark | null,
  column: GradebookColumnConfig | null,
  settings: GradebookSettingsBody,
  now: number
): StudentGradeEntry | null {
  if (!row.assigned) return null;
  const final = resolveFinalScore(row, mark, column, {
    flagDefs: settings.flags,
    autoFlags: settings.autoFlags,
    now,
  });
  const vis = settings.studentVisibility;
  const defs = new Map(settings.flags.map((f) => [f.id, f]));
  const flags: StudentGradeFlag[] = [];
  if (vis.flags) {
    for (const f of final.flags) {
      const d = defs.get(f.id);
      if (d && d.visibility === 'students') {
        flags.push({ id: d.id, name: d.name, key: d.key, color: d.color });
      }
    }
  }
  const published = isPublishedFor(row, mark);
  const showScore = published && vis.scores;
  const excusedShown = flags.some((f) => defs.get(f.id)?.value === 'excluded');
  let status: StudentGradeEntry['status'] = showScore ? final.status : 'hidden';
  if (final.status === 'excluded')
    status = excusedShown ? 'excluded' : 'hidden';
  const scored = status === 'scored';
  return {
    kind: row.kind,
    title: studentTitleOf(row),
    dueAt: row.dueAt,
    status,
    points: scored ? final.points : null,
    max: scored ? final.max : null,
    pct: scored ? final.pct : null,
    flags,
    comment:
      published && vis.comments && mark?.comment?.shared
        ? mark.comment.text
        : null,
  };
}

export const GRADEBOOK_COLLECTIONS = {
  index: 'grade_index',
  marks: 'gradebook_marks',
  history: 'history',
  columns: 'gradebook_columns',
  userSettings: 'gradebook_settings',
  userClasses: 'gradebook_classes',
  districtConfigs: 'gradebook_district_configs',
  periodSets: 'grading_period_sets',
  studentGrades: 'student_grades',
  studentClasses: 'classes',
} as const;

export const PLC_GRADEBOOK_META_ID = 'gradebookSettings';
export const ORG_GRADEBOOK_SETTINGS_ID = 'gradebook';

export interface GradebookSettingsDoc extends GradebookSettingsBody {
  ownerUid: string;
  editorUids: string[];
  isDefault?: boolean;
  updatedAt: number;
}

export interface PlcGradebookSettingsDoc extends GradebookSettingsBody {
  updatedAt: number;
  updatedBy: string;
}

export interface DistrictGradebookConfigDoc extends GradebookSettingsBody {
  orgId: string;
  buildingIds: string[];
  isDefault: boolean;
  updatedAt: number;
}

export type GradebookConfigRef =
  | { source: 'personal'; configId: string }
  | { source: 'district'; configId: string }
  | { source: 'plc'; plcId: string };

export type GradebookSortKey =
  'last' | 'first' | 'overall' | 'column' | 'missing' | 'flag' | 'group';

export interface GradebookSort {
  key: GradebookSortKey;
  dir: 'asc' | 'desc';
  ref: string | null;
}

export interface GradebookClassStateDoc {
  rosterId: string;
  ownerUid: string;
  editorUids: string[];
  configRef: GradebookConfigRef | null;
  sort: GradebookSort | null;
  nameFormat: 'last-first' | 'first-last' | 'last-only' | 'first-only';
  cellFormat: 'percent' | 'points';
  cardLayouts: Record<string, string[]>;
  updatedAt: number;
}

export interface GradingPeriod {
  id: string;
  label: string;
  start: string;
  end: string;
}

export interface GradingPeriodSetDoc {
  name: string;
  orgId: string;
  buildingIds: string[];
  periods: GradingPeriod[];
  updatedAt: number;
}

export interface GradebookOrgSettingsDoc
  extends ProficiencyScale, LegacyScaleFields {
  updatedAt: number;
}

export type WorkKind = 'work' | 'resource';

const RESOURCE_BY_DEFAULT: readonly GradebookKind[] = [
  'guided-learning',
  'mini-app',
  'activity-wall',
];

export function resolveWorkKind(
  kind: GradebookKind,
  session: { workKind?: unknown; kind?: unknown } | null | undefined
): WorkKind {
  const explicit = session?.workKind;
  if (explicit === 'work' || explicit === 'resource') return explicit;
  if (kind === 'flashcards')
    return session?.kind === 'study' ? 'resource' : 'work';
  return RESOURCE_BY_DEFAULT.includes(kind) ? 'resource' : 'work';
}

export function isResourceSession(
  kind: GradebookKind,
  session: { workKind?: unknown; kind?: unknown } | null | undefined
): boolean {
  return resolveWorkKind(kind, session) === 'resource';
}

export interface GradebookPushEntry {
  pseudonymUid: string;
  pointsEarned: number;
}

export interface GradebookPushCell {
  student: { uid: string };
  final: FinalScore;
}

export interface GradebookPushPlan {
  entries: GradebookPushEntry[];
  missing: string[];
  awaiting: number;
  excluded: number;
}

export function buildGradebookPushPlan(
  cells: readonly GradebookPushCell[],
  maxPoints: number
): GradebookPushPlan {
  const plan: GradebookPushPlan = {
    entries: [],
    missing: [],
    awaiting: 0,
    excluded: 0,
  };
  for (const { student, final } of cells) {
    if (final.status === 'awaiting') {
      plan.awaiting++;
      continue;
    }
    if (final.status === 'excluded') {
      plan.excluded++;
      continue;
    }
    const raw =
      final.status === 'scored' &&
      final.pct !== null &&
      Number.isFinite(final.pct) &&
      (final.source === 'raw' || final.source === 'override');
    if (!raw) {
      if (
        final.status !== 'not-assigned' &&
        final.flags.some((f) => f.id === 'missing')
      ) {
        plan.missing.push(student.uid);
      }
      continue;
    }
    plan.entries.push({
      pseudonymUid: student.uid,
      pointsEarned: Math.max(
        0,
        Math.min(
          maxPoints,
          Math.round(((final.pct ?? 0) / 100) * maxPoints * 100) / 100
        )
      ),
    });
  }
  return plan;
}

export function schoologyMaxPoints(
  cells: readonly { final: FinalScore }[],
  config: GradebookColumnConfig | null
): number | null {
  if (config?.maxPointsOverride != null) return config.maxPointsOverride;
  let max: number | null = null;
  for (const { final } of cells) {
    if (
      final.max !== null &&
      final.max > 0 &&
      (max === null || final.max > max)
    ) {
      max = final.max;
    }
  }
  return max;
}

export function newColumnConfig(
  base: Pick<GradebookColumnConfig, 'kind' | 'sessionId' | 'ownerUid'>
): GradebookColumnConfig {
  return {
    ...base,
    editorUids: [],
    category: null,
    countsTowardOverall: true,
    maxPointsOverride: null,
    attemptPolicy: DEFAULT_ATTEMPT_POLICY,
    targets: [],
    hiddenInRosterIds: [],
    updatedAt: Date.now(),
  };
}
