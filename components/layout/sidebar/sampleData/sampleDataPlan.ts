// Pure builders for the dev Sample data: library items in their real shapes, and the sample class targets.
import type {
  ActivityWallAssignment,
  ActivityWallLibraryEntry,
  ClassRoster,
  FlashcardAssignment,
  FlashcardSet,
  GuidedLearningAssignment,
  GuidedLearningSet,
  GuidedLearningStep,
  MiniAppAnswerKey,
  MiniAppAssignment,
  MiniAppItem,
  QuizAssignment,
  QuizData,
  QuizQuestion,
  RosterGroup,
  Student,
  StudentOverride,
  VideoActivityAssignment,
  VideoActivityData,
  VideoActivityQuestion,
  WritingAssignmentDefinition,
  WritingAssignmentRecord,
} from '@/types';
import {
  EMPTY_ASSIGN_TARGETING_VALUE,
  type AssignTargetingValue,
} from '@/utils/studentTargetRef';
import { buildDefaultWall } from '@/utils/activityWallNormalize';

export type SampleKind =
  | 'quiz'
  | 'video-activity'
  | 'guided-learning'
  | 'flashcards'
  | 'mini-app'
  | 'writing'
  | 'activity-wall';

export interface SampleClass {
  slug: string;
  title: string;
  students: { firstName: string; lastName: string; email: string }[];
  teams?: { name: string; emails: string[] }[];
  accommodations?: Record<string, StudentOverride>;
}

export interface SampleQuestion {
  id: string;
  type: 'MC' | 'free-response';
  text: string;
  correctAnswer: string;
  incorrectAnswers: string[];
  points: number;
  targets: NonNullable<QuizQuestion['targets']>;
  timestamp?: number;
}

export interface SampleItem {
  key: string;
  kind: SampleKind;
  title: string;
  questions: SampleQuestion[];
  attemptLimit: number;
  dueAt: number;
  openAt?: number;
  modifications?: boolean;
  youtubeUrl?: string;
}

export interface CreatedItem {
  key: string;
  kind: SampleKind;
  sessionId: string;
  libraryId: string;
  driveFileId: string;
}

/** One answer-key row the server answers from. */
export interface FillKeyQuestion {
  id: string;
  type: string;
  correctAnswer: string;
  incorrectAnswers: string[];
  points?: number;
}

/** Student teams and accommodations for a sample class, keyed by this roster's student ids. */
export function rosterExtras(
  cls: SampleClass,
  students: readonly Pick<Student, 'id' | 'email'>[]
): {
  groups: RosterGroup[];
  defaultOverridesByStudentId: Record<string, StudentOverride>;
} {
  const idByEmail = new Map(
    students.flatMap((s) => (s.email ? [[s.email.toLowerCase(), s.id]] : []))
  );
  const ids = (emails: readonly string[]) =>
    emails.flatMap((e) => idByEmail.get(e) ?? []);
  return {
    groups: (cls.teams ?? []).map((t) => ({
      id: `${cls.slug}-${t.name.toLowerCase().replace(/\W+/g, '-')}`,
      name: t.name,
      studentIds: ids(t.emails),
      inGroupMaker: true,
    })),
    defaultOverridesByStudentId: Object.fromEntries(
      Object.entries(cls.accommodations ?? {}).flatMap(([email, o]) => {
        const id = idByEmail.get(email);
        return id ? [[id, o]] : [];
      })
    ),
  };
}

/** Sample students a roster is still missing, numbered after the ones it has. */
export function missingStudents(
  cls: SampleClass,
  existing: readonly Student[],
  newId: () => string
): Student[] {
  const have = new Set(
    existing.flatMap((s) => (s.email ? [s.email.toLowerCase()] : []))
  );
  return cls.students
    .filter((s) => !have.has(s.email))
    .map((s, i) => ({
      id: newId(),
      firstName: s.firstName,
      lastName: s.lastName,
      pin: String(existing.length + i + 1).padStart(2, '0'),
      email: s.email,
    }));
}

export function toQuizData(
  item: SampleItem,
  id: string,
  now: number
): QuizData {
  return {
    id,
    title: item.title,
    questions: item.questions.map((q): QuizQuestion => ({
      id: q.id,
      timeLimit: 0,
      text: q.text,
      type: q.type,
      correctAnswer: q.correctAnswer,
      incorrectAnswers: q.incorrectAnswers,
      points: q.points,
      targets: q.targets,
    })),
    createdAt: now,
    updatedAt: now,
  };
}

export function toVideoActivityData(
  item: SampleItem,
  id: string,
  now: number
): VideoActivityData {
  return {
    id,
    title: item.title,
    youtubeUrl: item.youtubeUrl ?? '',
    questions: item.questions.map((q, i): VideoActivityQuestion => ({
      id: q.id,
      timeLimit: 0,
      text: q.text,
      type: q.type === 'free-response' ? 'SA' : 'MC',
      correctAnswer: q.correctAnswer,
      incorrectAnswers: q.incorrectAnswers,
      points: q.points,
      targets: q.targets,
      timestamp: q.timestamp ?? 30 + i * 45,
    })),
    createdAt: now,
    updatedAt: now,
  };
}

/** The sample diagram, served from the app's own origin. */
export const SAMPLE_GL_IMAGE = '/playground-samples/cell.svg';

const rotate = <T>(list: T[], by: number): T[] => {
  const k = by % Math.max(1, list.length);
  return [...list.slice(k), ...list.slice(0, k)];
};

/** A Guided Learning set: one intro popover, then one multiple choice step per question. */
export function toGuidedLearningSet(
  item: SampleItem,
  id: string,
  now: number,
  origin: string
): GuidedLearningSet {
  const steps: GuidedLearningStep[] = [
    {
      id: `${item.key}-intro`,
      xPct: 50,
      yPct: 20,
      imageIndex: 0,
      label: 'Start here',
      interactionType: 'text-popover',
      text: `Explore the diagram to review ${item.title.toLowerCase()}.`,
    },
    ...item.questions.map((q, i): GuidedLearningStep => ({
      id: q.id,
      xPct: 20 + ((i * 23) % 60),
      yPct: 35 + ((i * 17) % 45),
      imageIndex: 0,
      interactionType: 'question',
      question: {
        type: 'multiple-choice',
        text: q.text,
        choices: rotate([q.correctAnswer, ...q.incorrectAnswers], i),
        correctAnswer: q.correctAnswer,
      },
      targets: q.targets,
    })),
  ];
  return {
    id,
    title: item.title,
    imageUrls: [`${origin}${SAMPLE_GL_IMAGE}`],
    steps,
    mode: 'guided',
    createdAt: now,
    updatedAt: now,
  };
}

/** A flashcard set: each question's text is the term and its answer the definition. */
export function toFlashcardSet(
  item: SampleItem,
  id: string,
  now: number
): FlashcardSet {
  const targets = [
    ...new Map(
      item.questions.flatMap((q) => q.targets).map((t) => [t.id, t])
    ).values(),
  ];
  return {
    id,
    title: item.title,
    termLanguage: 'en',
    definitionLanguage: 'en',
    cards: item.questions.map((q) => ({
      id: q.id,
      term: q.text,
      definition: q.correctAnswer,
    })),
    ...(targets.length > 0 ? { targets } : {}),
    createdAt: now,
    updatedAt: now,
  };
}

const escapeHtml = (text: string): string =>
  text.replace(
    /[&<>"']/g,
    (ch) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        ch
      ] ?? ch
  );

/** A small multiple choice app that reports through `SpartBoard.submit`. */
export function sampleMiniAppHtml(item: SampleItem): string {
  const blocks = item.questions
    .map((q, i) => {
      const choices = rotate([q.correctAnswer, ...q.incorrectAnswers], i)
        .map(
          (c) =>
            `<button type="button" class="opt" data-v="${escapeHtml(c)}">${escapeHtml(c)}</button>`
        )
        .join('');
      return `<section data-q="${escapeHtml(q.id)}"><h2>${i + 1}. ${escapeHtml(q.text)}</h2><div class="opts">${choices}</div></section>`;
    })
    .join('');
  return `<!doctype html>
<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
body{margin:0;font-family:Lexend,system-ui,sans-serif;background:#f8fafc;color:#1e293b}
main{max-width:720px;margin:0 auto;padding:24px}
h1{font-size:22px;margin:0 0 16px}
section{background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin-bottom:12px}
h2{font-size:16px;margin:0 0 12px}
.opts{display:grid;gap:8px}
.opt{text-align:left;padding:10px 12px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;font:inherit;cursor:pointer}
.opt.on{background:#334155;color:#fff;border-color:#334155}
#submit{padding:12px 20px;border:0;border-radius:8px;background:#334155;color:#fff;font:inherit;cursor:pointer}
#done{margin-left:12px}
</style></head><body><main><h1>${escapeHtml(item.title)}</h1>${blocks}
<button id="submit" type="button" data-spart-submit>Submit</button><span id="done"></span></main>
<script>
document.querySelectorAll('.opts').forEach(function(g){g.querySelectorAll('.opt').forEach(function(b){b.onclick=function(){g.querySelectorAll('.opt').forEach(function(x){x.classList.remove('on')});b.classList.add('on');};});});
document.getElementById('submit').onclick=function(){
  if(!window.SpartBoard)return;
  var items=[];document.querySelectorAll('section').forEach(function(s){var on=s.querySelector('.opt.on');items.push({id:s.getAttribute('data-q'),answer:on?on.getAttribute('data-v'):''});});
  SpartBoard.submit({items:items});document.getElementById('done').textContent='Submitted.';
};
</script></body></html>`;
}

/** A Mini App that collects results, with its manifest and the key kept out of the HTML. */
export function toMiniApp(
  item: SampleItem,
  id: string,
  now: number
): { app: MiniAppItem; key: MiniAppAnswerKey } {
  const targets = [
    ...new Map(
      item.questions.flatMap((q) => q.targets).map((t) => [t.id, t])
    ).values(),
  ];
  return {
    app: {
      id,
      title: item.title,
      html: sampleMiniAppHtml(item),
      createdAt: now,
      collectsResults: true,
      manifest: {
        questions: item.questions.map((q) => ({
          id: q.id,
          type: 'mc' as const,
          prompt: q.text,
          points: q.points,
        })),
      },
      ...(targets.length > 0 ? { targets } : {}),
    },
    key: {
      questions: Object.fromEntries(
        item.questions.map((q) => [q.id, { correct: q.correctAnswer }])
      ),
    },
  };
}

/**
 * The live sample quiz's modifications: each roster's standing accommodations,
 * plus fewer answer choices for some students and fewer questions for one.
 */
export function sampleTargeting(
  item: SampleItem,
  rosters: readonly ClassRoster[]
): AssignTargetingValue {
  const base: AssignTargetingValue = {
    ...EMPTY_ASSIGN_TARGETING_VALUE,
    dueAt: item.dueAt,
    ...(item.openAt ? { openAt: item.openAt } : {}),
    // Several classes each get their own row, as a Scheduled assign from the stepper does.
    ...(rosters.length >= 2
      ? { periodPlan: { mode: 'assignment' as const } }
      : {}),
  };
  if (!item.modifications) return base;
  const overridesByKey: Record<string, StudentOverride> = {};
  const mc = item.questions.filter((q) => q.type === 'MC');
  for (const roster of rosters) {
    const byId = new Map(roster.students.map((s) => [s.id, s]));
    for (const [id, o] of Object.entries(
      roster.defaultOverridesByStudentId ?? {}
    )) {
      const email = byId.get(id)?.email;
      if (email) overridesByKey[`test:${email.toLowerCase()}`] = { ...o };
    }
    const plain = roster.students.filter(
      (s) =>
        s.email &&
        !s.email.endsWith('@orono.k12.mn.us') &&
        !roster.defaultOverridesByStudentId?.[s.id]
    );
    for (const s of plain.slice(0, 2)) {
      overridesByKey[`test:${(s.email ?? '').toLowerCase()}`] = {
        hiddenOptionIdsByQuestion: Object.fromEntries(
          mc.map((q) => [q.id, q.incorrectAnswers.slice(0, 1)])
        ),
      };
    }
    const fewer = plain[2];
    if (fewer?.email)
      overridesByKey[`test:${fewer.email.toLowerCase()}`] = {
        questionIds: mc.slice(0, Math.max(1, mc.length - 2)).map((q) => q.id),
      };
  }
  return { ...base, overridesByKey };
}

/** True when an assignment reaches at least one sample class. */
export function reachesSampleClass(
  rosterIds: readonly string[] | undefined,
  sampleRosterIds: ReadonlySet<string>
): boolean {
  return (rosterIds ?? []).some((id) => sampleRosterIds.has(id));
}

/** Open quiz assignments on the sample classes, still taking work. */
export function openQuizAssignments(
  assignments: readonly QuizAssignment[],
  sampleRosterIds: ReadonlySet<string>
): QuizAssignment[] {
  return assignments.filter(
    (a) =>
      a.status !== 'inactive' &&
      a.mode !== 'view-only' &&
      reachesSampleClass(a.rosterIds, sampleRosterIds)
  );
}

export function openVideoAssignments(
  assignments: readonly VideoActivityAssignment[],
  sampleRosterIds: ReadonlySet<string>
): VideoActivityAssignment[] {
  return assignments.filter(
    (a) =>
      a.status !== 'inactive' &&
      a.mode !== 'view-only' &&
      reachesSampleClass(a.rosterIds, sampleRosterIds)
  );
}

export function openGuidedLearningAssignments(
  assignments: readonly GuidedLearningAssignment[],
  sampleRosterIds: ReadonlySet<string>
): GuidedLearningAssignment[] {
  return assignments.filter(
    (a) =>
      a.status === 'active' &&
      a.assignmentMode !== 'view-only' &&
      reachesSampleClass(a.rosterIds, sampleRosterIds)
  );
}

/** Open flashcard Checks on the sample classes; Study sets collect no work. */
export function openFlashcardChecks(
  assignments: readonly FlashcardAssignment[],
  sampleRosterIds: ReadonlySet<string>
): FlashcardAssignment[] {
  return assignments.filter(
    (a) =>
      a.status === 'active' &&
      a.kind === 'check' &&
      reachesSampleClass(a.rosterIds, sampleRosterIds)
  );
}

/** A points-graded Writing assignment from the item's one written question. */
export function toWritingAssignment(
  item: SampleItem,
  id: string,
  now: number
): WritingAssignmentDefinition {
  const q = item.questions[0];
  return {
    id,
    title: item.title,
    prompt: q?.text ?? '',
    grading: { mode: 'points', points: q?.points ?? 10 },
    ...(q && q.targets.length > 0 ? { targets: q.targets } : {}),
    createdAt: now,
    updatedAt: now,
  };
}

/** A text wall that shows names, prompted by the item's one written question. */
export function toActivityWall(
  item: SampleItem,
  id: string,
  now: number
): ActivityWallLibraryEntry {
  return {
    ...buildDefaultWall({ identificationMode: 'name' }),
    id,
    title: item.title,
    prompt: item.questions[0]?.text ?? '',
    showNames: true,
    createdAt: now,
    updatedAt: now,
  };
}

/** Open walls on the sample classes. */
export function openWallAssignments(
  assignments: readonly ActivityWallAssignment[],
  sampleRosterIds: ReadonlySet<string>
): ActivityWallAssignment[] {
  return assignments.filter(
    (a) =>
      a.status === 'active' && reachesSampleClass(a.rosterIds, sampleRosterIds)
  );
}

export function openWritingRecords(
  records: readonly WritingAssignmentRecord[],
  sampleRosterIds: ReadonlySet<string>
): WritingAssignmentRecord[] {
  return records.filter(
    (r) =>
      r.status === 'active' && reachesSampleClass(r.rosterIds, sampleRosterIds)
  );
}

/** Open Mini App assignments on the sample classes that collect work. */
export function openMiniAppAssignments(
  assignments: readonly MiniAppAssignment[],
  sampleRosterIds: ReadonlySet<string>
): MiniAppAssignment[] {
  return assignments.filter(
    (a) =>
      a.status === 'active' &&
      a.mode === 'submissions' &&
      reachesSampleClass(a.rosterIds, sampleRosterIds)
  );
}

/** A quiz's answer key, in the shape the server answers from. */
export function quizKey(questions: readonly QuizQuestion[]): FillKeyQuestion[] {
  return questions.map((q) => ({
    id: q.id,
    type: q.type,
    correctAnswer: q.correctAnswer,
    incorrectAnswers: q.incorrectAnswers,
    points: q.points ?? 1,
  }));
}
