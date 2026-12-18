// Professional Learning progress (docs/plans/PROFESSIONAL_LEARNING.md L8, L13): who may take a module and what finishing a Part does.

export interface PlPart {
  id: string;
  kind: string;
  itemId: string;
  requirement: { kind: string; minPercent: number };
}

export interface PlModule {
  status: string;
  catalog: boolean;
  parts: PlPart[];
  version: number;
  /** A one-part module made from an Assign to staff link (L30): any district staff may take it. */
  staffLink?: boolean;
}

export interface PlAssignment {
  moduleId: string;
  positionIds: string[];
  buildingIds: string[];
  emails: string[];
}

export interface PlMember {
  email: string;
  positionId: string;
  buildingIds: string[];
}

export interface PlPartDone {
  at: number;
  text?: string;
  /** The activity's percent when the Part was checked against it. */
  score?: number;
}

/** What the learner's activity response shows: whether it was submitted, and its percent once scored. */
export interface ActivityResult {
  submitted: boolean;
  pct: number | null;
}

export interface PlProgress {
  moduleId: string;
  moduleVersion: number;
  assignmentId: string | null;
  state: 'in-progress' | 'completed';
  parts: Record<string, PlPartDone>;
  /** When the learner entered each Event Part's check-in code (L9). */
  checkedIn?: Record<string, number>;
  startedAt: number;
  updatedAt: number;
  completedAt: number | null;
}

/** Parts a learner finishes on the Professional Learning page. */
export const SELF_SERVE_KINDS: readonly string[] = [
  'link',
  'reflection',
  'event',
];
/** Activity Parts with a staff session the module owns, checked against the learner's response (B11, B12). */
export const SESSION_KINDS: readonly string[] = [
  'quiz',
  'video-activity',
  'guided-learning',
  'mini-app',
  'flashcards',
];
/** How a Part's session runs when its requirement decides it: a Flashcards Check takes a submission, Study doesn't. */
export const sessionVariant = (part: PlPart): string =>
  part.kind === 'flashcards'
    ? part.requirement.kind === 'submit'
      ? 'check'
      : 'study'
    : '';
/** Requirements that need the learner's response, not just opening the Part. */
export const CHECKED_REQUIREMENTS: readonly string[] = ['submit', 'score'];
export const MAX_REFLECTION = 5000;

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

export function readModule(data: unknown): PlModule | null {
  if (!data || typeof data !== 'object') return null;
  const d: Record<string, unknown> = { ...data };
  const parts: PlPart[] = [];
  if (Array.isArray(d.parts)) {
    for (const raw of d.parts as unknown[]) {
      if (!raw || typeof raw !== 'object') continue;
      const p: Record<string, unknown> = { ...raw };
      if (typeof p.id !== 'string' || typeof p.kind !== 'string') continue;
      const req: Record<string, unknown> =
        p.requirement && typeof p.requirement === 'object'
          ? { ...p.requirement }
          : {};
      parts.push({
        id: p.id,
        kind: p.kind,
        itemId: typeof p.itemId === 'string' ? p.itemId : '',
        requirement: {
          kind: typeof req.kind === 'string' ? req.kind : 'none',
          minPercent: typeof req.minPercent === 'number' ? req.minPercent : 0,
        },
      });
    }
  }
  return {
    status: d.status === 'published' ? 'published' : 'draft',
    catalog: d.catalog === true,
    parts,
    version: typeof d.version === 'number' ? d.version : 1,
    ...(d.staffLink === true ? { staffLink: true } : {}),
  };
}

export function readAssignment(data: unknown): PlAssignment | null {
  if (!data || typeof data !== 'object') return null;
  const d: Record<string, unknown> = { ...data };
  if (typeof d.moduleId !== 'string') return null;
  return {
    moduleId: d.moduleId,
    positionIds: strings(d.positionIds),
    buildingIds: strings(d.buildingIds),
    emails: strings(d.emails).map((e) => e.toLowerCase()),
  };
}

/** An assignment reaches a person named in it, or one whose position and building both match its lists (an empty list matches anyone). */
export function assignmentReaches(a: PlAssignment, m: PlMember): boolean {
  if (a.emails.includes(m.email)) return true;
  if (a.positionIds.length === 0 && a.buildingIds.length === 0) return false;
  const positionOk =
    a.positionIds.length === 0 || a.positionIds.includes(m.positionId);
  const buildingOk =
    a.buildingIds.length === 0 ||
    a.buildingIds.some((b) => m.buildingIds.includes(b));
  return positionOk && buildingOk;
}

export type CompleteError =
  | 'not-found'
  | 'not-available'
  | 'not-self-serve'
  | 'locked'
  | 'text-required'
  | 'already-completed'
  | 'not-submitted'
  | 'score-pending'
  | 'score-low'
  | 'not-checked-in';

/** The progress after a learner finishes one Part, or why they can't. */
export function completePart(
  module: PlModule,
  prior: PlProgress | null,
  input: {
    moduleId: string;
    partId: string;
    text: string;
    assignmentId: string | null;
  },
  now: number,
  result: ActivityResult | null = null
): PlProgress | CompleteError {
  if (module.status !== 'published') return 'not-available';
  const index = module.parts.findIndex((p) => p.id === input.partId);
  if (index < 0) return 'not-found';
  if (prior?.state === 'completed') return 'already-completed';
  const part = module.parts[index];
  const checked =
    SESSION_KINDS.includes(part.kind) &&
    CHECKED_REQUIREMENTS.includes(part.requirement.kind);
  if (
    !SELF_SERVE_KINDS.includes(part.kind) &&
    !SESSION_KINDS.includes(part.kind)
  ) {
    return 'not-self-serve';
  }
  const done = prior?.parts ?? {};
  // An Event happens on its day, so attending it is never locked behind earlier Parts.
  const gated =
    part.kind !== 'event' &&
    module.parts
      .slice(0, index)
      .some((p) => p.requirement.kind !== 'none' && !done[p.id]);
  if (gated) return 'locked';
  if (part.kind === 'event' && !prior?.checkedIn?.[part.id]) {
    return 'not-checked-in';
  }
  const text = input.text.trim().slice(0, MAX_REFLECTION);
  if (part.kind === 'reflection' && !text) return 'text-required';
  if (checked) {
    if (!result?.submitted) return 'not-submitted';
    if (part.requirement.kind === 'score') {
      if (result.pct === null) return 'score-pending';
      if (result.pct < part.requirement.minPercent) return 'score-low';
    }
  }

  const entry: PlPartDone =
    part.kind === 'reflection'
      ? { at: now, text }
      : result?.pct != null
        ? { at: now, score: result.pct }
        : { at: now };
  const parts: Record<string, PlPartDone> = { ...done, [part.id]: entry };
  const finished = module.parts.every((p) => parts[p.id]);
  return {
    moduleId: input.moduleId,
    moduleVersion: module.version,
    assignmentId: prior?.assignmentId ?? input.assignmentId,
    state: finished ? 'completed' : 'in-progress',
    parts,
    ...(prior?.checkedIn ? { checkedIn: prior.checkedIn } : {}),
    startedAt: prior?.startedAt ?? now,
    updatedAt: now,
    completedAt: finished ? now : null,
  };
}

/** The progress after a learner enters an Event Part's check-in code, or why they can't. */
export function checkInEvent(
  module: PlModule,
  prior: PlProgress | null,
  input: { moduleId: string; partId: string; assignmentId: string | null },
  now: number
): PlProgress | CompleteError {
  if (module.status !== 'published') return 'not-available';
  const part = module.parts.find((p) => p.id === input.partId);
  if (!part) return 'not-found';
  if (part.kind !== 'event') return 'not-self-serve';
  if (prior?.state === 'completed') return 'already-completed';
  return {
    moduleId: input.moduleId,
    moduleVersion: module.version,
    assignmentId: prior?.assignmentId ?? input.assignmentId,
    state: 'in-progress',
    parts: prior?.parts ?? {},
    checkedIn: { ...prior?.checkedIn, [part.id]: now },
    startedAt: prior?.startedAt ?? now,
    updatedAt: now,
    completedAt: null,
  };
}

/** Event code letters: CODE_ALPHABET, short enough to type from across a room. */
export const EVENT_CODE_LENGTH = 6;

/** Which Event code a learner typed: check-in, check-out, or neither. */
export function eventStage(
  codes: { checkIn: string; checkOut: string } | null,
  typed: string
): 'in' | 'out' | null {
  const code = typed.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!codes || code.length !== EVENT_CODE_LENGTH) return null;
  if (code === codes.checkIn) return 'in';
  if (code === codes.checkOut) return 'out';
  return null;
}

/** An Event Part's codes from its stored entry, or null. */
export function readEventCodes(
  data: unknown,
  partId: string
): { checkIn: string; checkOut: string } | null {
  if (!data || typeof data !== 'object') return null;
  const raw: unknown = (data as Record<string, unknown>)[partId];
  if (!raw || typeof raw !== 'object') return null;
  const e: Record<string, unknown> = { ...raw };
  return typeof e.checkIn === 'string' && typeof e.checkOut === 'string'
    ? { checkIn: e.checkIn, checkOut: e.checkOut }
    : null;
}

/** A stored progress doc, or null when it is missing or unreadable. */
export function readProgress(data: unknown): PlProgress | null {
  if (!data || typeof data !== 'object') return null;
  const d: Record<string, unknown> = { ...data };
  if (typeof d.moduleId !== 'string') return null;
  const parts: Record<string, PlPartDone> = {};
  if (d.parts && typeof d.parts === 'object') {
    const entries: [string, unknown][] = Object.entries(d.parts);
    for (const [id, raw] of entries) {
      if (!raw || typeof raw !== 'object') continue;
      const p: Record<string, unknown> = { ...raw };
      if (typeof p.at !== 'number') continue;
      parts[id] = {
        at: p.at,
        ...(typeof p.text === 'string' ? { text: p.text } : {}),
        ...(typeof p.score === 'number' ? { score: p.score } : {}),
      };
    }
  }
  const num = (v: unknown, fallback: number) =>
    typeof v === 'number' ? v : fallback;
  const checkedIn: Record<string, number> = {};
  if (d.checkedIn && typeof d.checkedIn === 'object') {
    const entries: [string, unknown][] = Object.entries(d.checkedIn);
    for (const [id, at] of entries) {
      if (typeof at === 'number') checkedIn[id] = at;
    }
  }
  return {
    moduleId: d.moduleId,
    moduleVersion: num(d.moduleVersion, 1),
    assignmentId: typeof d.assignmentId === 'string' ? d.assignmentId : null,
    state: d.state === 'completed' ? 'completed' : 'in-progress',
    parts,
    ...(Object.keys(checkedIn).length ? { checkedIn } : {}),
    startedAt: num(d.startedAt, 0),
    updatedAt: num(d.updatedAt, 0),
    completedAt: typeof d.completedAt === 'number' ? d.completedAt : null,
  };
}

/** Where a kind keeps a learner's work on its session, under the learner's uid. */
export const RESPONSE_PATHS: Record<string, [string, string]> = {
  quiz: ['quiz_sessions', 'responses'],
  'video-activity': ['video_activity_sessions', 'responses'],
  'guided-learning': ['guided_learning_sessions', 'responses'],
  'mini-app': ['mini_app_sessions', 'submissions'],
  flashcards: ['flashcard_sessions', 'progress'],
};

/** Kinds the gradebook scorer reads; the rest are checked by their own submitted field. */
export const SCORED_KINDS: readonly string[] = ['quiz', 'video-activity'];

/** Whether an unscored kind's response doc shows a submission: Guided Learning's finish, a Mini App or Flashcards Check submit. */
export function responseSubmitted(kind: string, response: unknown): boolean {
  if (!response || typeof response !== 'object') return false;
  const r: Record<string, unknown> = { ...response };
  const at = kind === 'guided-learning' ? r.completedAt : r.submittedAt;
  return typeof at === 'number' && at > 0;
}

/** The module fields a record and certificate keep as they were at completion (L22). */
export interface PlModuleInfo {
  title: string;
  hours: number;
  category: string;
  topics: string[];
  objective: string;
  sponsor: string;
}

export function readModuleInfo(data: unknown): PlModuleInfo {
  const d: Record<string, unknown> =
    data && typeof data === 'object' ? { ...data } : {};
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  return {
    title: text(d.title),
    hours: typeof d.hours === 'number' && d.hours > 0 ? d.hours : 0,
    category: text(d.category),
    topics: strings(d.topics),
    objective: text(d.objective),
    sponsor: text(d.ownerName),
  };
}

export const PL_PROVIDER = 'Orono Public Schools';
/** Certificate code letters: no 0/O, 1/I/L or U, so a code read off paper types back right. */
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
export const CODE_LENGTH = 12;
export const CODE_ALPHABET_SIZE = CODE_ALPHABET.length;

/** A certificate code from random letter indexes (0 to CODE_ALPHABET_SIZE - 1), one letter each. */
export function certificateCode(bytes: Uint8Array): string {
  if (bytes.length < CODE_LENGTH) throw new Error('Not enough random bytes.');
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

/** An Event code from random letter indexes (0 to CODE_ALPHABET_SIZE - 1), one letter each. */
export function eventCode(bytes: Uint8Array): string {
  if (bytes.length < EVENT_CODE_LENGTH)
    throw new Error('Not enough random bytes.');
  let out = '';
  for (let i = 0; i < EVENT_CODE_LENGTH; i++) {
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return out;
}

/** The mean percent of the scored Parts, or null when none were scored. */
export function moduleScore(progress: PlProgress): number | null {
  const scores = Object.values(progress.parts)
    .map((p) => p.score)
    .filter((s): s is number => typeof s === 'number');
  if (scores.length === 0) return null;
  return Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
}

/** The record and public certificate for a finished module, or null while any Part is open. */
export function completionDocs(
  info: PlModuleInfo,
  progress: PlProgress,
  person: { email: string; uid: string; name: string },
  code: string
): {
  record: Record<string, unknown>;
  certificate: Record<string, unknown>;
} | null {
  if (progress.state !== 'completed' || progress.completedAt === null) {
    return null;
  }
  const shared = {
    participant: person.name || person.email,
    title: info.title,
    provider: PL_PROVIDER,
    hours: info.hours,
    category: info.category,
    topics: info.topics,
    objective: info.objective,
    sponsor: info.sponsor,
    completedAt: progress.completedAt,
  };
  return {
    record: {
      ...shared,
      email: person.email,
      uid: person.uid,
      moduleId: progress.moduleId,
      moduleVersion: progress.moduleVersion,
      assignmentId: progress.assignmentId,
      startedAt: progress.startedAt,
      score: moduleScore(progress),
      certificateCode: code,
    },
    certificate: { ...shared, code },
  };
}

/** Where each kind's staff session names the Library item it came from. */
export const SOURCE_ID_FIELDS: Record<string, string> = {
  quiz: 'quizId',
  'video-activity': 'activityId',
  'guided-learning': 'setId',
  'mini-app': 'appId',
  flashcards: 'setId',
};

export const FOLD_PART_ID = 'activity';
export const foldModuleId = (kind: string, sessionId: string): string =>
  `staff-${kind}-${sessionId}`;

/** Whether a module's pl_sessions doc (functions-only) is the fold's own, so an editor can't set staffLink to skip assignments. */
export function isFoldedModule(moduleId: string, sessions: unknown): boolean {
  const rec = (v: unknown): Record<string, unknown> =>
    v && typeof v === 'object' ? { ...v } : {};
  const e = rec(rec(rec(sessions).parts)[FOLD_PART_ID]);
  return (
    typeof e.kind === 'string' &&
    typeof e.sessionId === 'string' &&
    foldModuleId(e.kind, e.sessionId) === moduleId
  );
}

/** The requirement an Assign to staff session already implies: a submission where it takes one, else opening it. */
function foldRequirement(kind: string, s: Record<string, unknown>): string {
  if (kind === 'guided-learning') {
    return s.assignmentMode === 'submissions' ? 'submit' : 'view';
  }
  if (kind === 'mini-app')
    return s.submissionsEnabled === true ? 'submit' : 'view';
  if (kind === 'flashcards') return s.kind === 'check' ? 'submit' : 'view';
  return 'submit';
}

/** The one-part module and its session entry for a teacher's Assign to staff session, or null when it isn't one (L30). */
export function foldSession(
  kind: string,
  sessionId: string,
  session: unknown,
  owner: { email: string; name: string },
  now: number
): {
  moduleId: string;
  module: Record<string, unknown>;
  entry: Record<string, unknown>;
} | null {
  if (!session || typeof session !== 'object') return null;
  const s: Record<string, unknown> = { ...session };
  const field = SOURCE_ID_FIELDS[kind];
  const itemId = field && typeof s[field] === 'string' ? s[field] : '';
  if (
    s.audience !== 'staff' ||
    !itemId ||
    !owner.email ||
    (typeof s.teacherUid === 'string' && s.teacherUid.startsWith('pl:'))
  ) {
    return null;
  }
  const title =
    [s.title, s.quizTitle, s.activityTitle, s.appTitle, s.assignmentName]
      .find((t): t is string => typeof t === 'string' && t.trim() !== '')
      ?.trim()
      .slice(0, 200) ?? 'Untitled activity';
  const part: PlPart = {
    id: FOLD_PART_ID,
    kind,
    itemId,
    requirement: { kind: foldRequirement(kind, s), minPercent: 0 },
  };
  return {
    moduleId: foldModuleId(kind, sessionId),
    module: {
      ownerEmail: owner.email.toLowerCase(),
      ownerName: owner.name,
      title,
      objective: '',
      hours: 0,
      category: '',
      topics: [],
      format: 'online',
      parts: [
        {
          id: part.id,
          kind,
          itemId,
          title,
          requirement:
            part.requirement.kind === 'submit'
              ? { kind: 'submit' }
              : { kind: 'view' },
        },
      ],
      status: 'published',
      catalog: false,
      staffLink: true,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
    entry: {
      kind,
      itemId,
      sessionId,
      variant: sessionVariant(part),
      ...(typeof s.code === 'string' ? { code: s.code } : {}),
      at: now,
    },
  };
}
