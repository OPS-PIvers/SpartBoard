// Client shapes and loaders for the Caseload page (SUPPORT_STAFF.md slice 2); mirrors functions/src/supportStaff/caseload.ts.
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import type {
  PaperBatch,
  QuizPublicQuestion,
  QuizQuestion,
  QuizResponse,
  QuizSession,
  QuizStimulus,
  StudentOverride,
  WritingResponse,
} from '@/types';
import type {
  SaveSharedInput,
  SetStartHoldInput,
  StaffSharedSets,
} from '@/utils/supportStaff/sharedAccommodations';
import type { StudentVersionCalls } from '@/hooks/useStudentVersions';
import type {
  StudentVersionServed,
  SupportNotesUnread,
  SupportRunAction,
  SupportRunKind,
  SupportStaffLogRow,
} from '@/utils/supportStaff/contract';
import type { SupportNotesSource } from '@/utils/supportStaff/notes';

export type CaseloadKind =
  | 'quiz'
  | 'video-activity'
  | 'guided-learning'
  | 'mini-app'
  | 'flashcards'
  | 'writing';

export interface CaseloadStudent {
  sourcedId: string;
  givenName: string;
  familyName: string;
}

export interface CaseloadWorkItem {
  kind: CaseloadKind;
  sessionId: string;
  title: string;
  createdAt: number | null;
  openAt: number | null;
  dueAt: number | null;
  closeAt: number | null;
  studentIds: string[];
  isNew: boolean;
}

export interface CaseloadClass {
  teacherUid: string;
  teacherName: string;
  rosterId: string;
  classlinkClassId: string;
  className: string;
  students: CaseloadStudent[];
  work: CaseloadWorkItem[];
}

/** One piece of work as one student has it (getCaseloadStudentV1). */
export interface CaseloadStudentWork extends Omit<
  CaseloadWorkItem,
  'studentIds'
> {
  /** The teacher ended it, or its close time has passed. */
  closed: boolean;
  /** The session fields the student's own page reads, with only this student's entries in per-student maps; absent from older servers. */
  session?: Record<string, unknown>;
  /** This student's own pointer (dates and overrides), if the teacher set one. */
  pointer?: Record<string, unknown> | null;
  status: CaseloadRowStatus;
  percent: number | null;
  awaitingGrade: boolean;
  submittedAt: number | null;
  /** Multi-attempt work: the cap (null = unlimited); absent when retakes don't apply. */
  attemptLimit?: number | null;
  /** Attempts submitted so far, with attemptLimit. */
  attemptsUsed?: number;
  /** Another attempt waits on the teacher. */
  retakeBlocked?: true;
}

export interface CaseloadStudentClass {
  teacherUid: string;
  teacherName: string;
  rosterId: string;
  classlinkClassId: string;
  className: string;
  /** The teacher's Class page copy as stored; read it with `readClassPageCopy`. */
  classPage: Record<string, unknown> | null;
  work: CaseloadStudentWork[];
}

/** Stands in for the student's uid in `session` maps (mirrors functions/src/supportStaff/caseload.ts). */
export const CASELOAD_STUDENT_KEY = 'caseload-student';

export const caseloadClassKey = (c: { teacherUid: string; rosterId: string }) =>
  `${c.teacherUid}/${c.rosterId}`;

/** One student on the rail, with every Class the caller sees them in (C3). */
export interface CaseloadRailStudent extends CaseloadStudent {
  classes: CaseloadClass[];
  /** Work assigned since the caller was added that they have not opened. */
  hasNew: boolean;
}

/** The Classes folded so each student appears once, A to Z. */
export function foldCaseloadStudents(
  classes: readonly CaseloadClass[]
): CaseloadRailStudent[] {
  const byId = new Map<string, CaseloadRailStudent>();
  for (const cls of classes) {
    for (const s of cls.students) {
      const row = byId.get(s.sourcedId) ?? { ...s, classes: [], hasNew: false };
      row.classes.push(cls);
      row.hasNew ||= cls.work.some(
        (w) => w.isNew && w.studentIds.includes(s.sourcedId)
      );
      byId.set(s.sourcedId, row);
    }
  }
  return [...byId.values()].sort(compareCaseloadStudents);
}

export interface CaseloadWorkInput {
  teacherUid: string;
  rosterId: string;
  kind: CaseloadKind;
  sessionId: string;
  /** A poll that already holds the questions skips re-reading them. */
  skipQuestions?: boolean;
  /** One student's drilldown: that row also carries its item-by-item detail. */
  studentSourcedId?: string;
}

export type CaseloadRowStatus = 'notStarted' | 'inProgress' | 'done';

/** How far one student is, counted the way the kind's monitor counts it (mirrors functions/src/supportStaff/progress.ts). */
export interface CaseloadProgress {
  unit: 'answered' | 'mastered' | 'slides' | 'words';
  done: number;
  /** Null when the work has no fixed count, such as words written. */
  total: number | null;
  /** Flashcards study: cards by streak. */
  buckets?: {
    new: number;
    learning: number;
    familiar: number;
    mastered: number;
  };
}

/** One card, slide or video question of one student's work (mirrors functions/src/supportStaff/progress.ts). */
export interface CaseloadDetailItem {
  label: string;
  state: 'done' | 'open' | 'new' | 'learning' | 'familiar' | 'mastered';
  answer?: string | null;
  correct?: boolean | null;
}

export interface CaseloadWorkRow {
  sourcedId: string;
  status: CaseloadRowStatus;
  percent: number | null;
  awaitingGrade: boolean;
  submittedAt: number | null;
  answered: number | null;
  /** Absent from older servers. */
  progress?: CaseloadProgress | null;
  /** When the student last did something on this work; absent from older servers. */
  activeAt?: number | null;
  response: QuizResponse | null;
  /** Sent only for the student a drilldown names; absent from older servers. */
  detail?: CaseloadDetailItem[] | null;
}

export interface CaseloadWorkResult {
  kind: CaseloadKind;
  sessionId: string;
  title: string;
  dueAt: number | null;
  rows: CaseloadWorkRow[];
  /** Quiz: every one of the caller's students has submitted, so answers show. */
  answersShown: boolean;
  questions: QuizQuestion[] | null;
  /** Sent with `questions`: what numbers them in each student's own order. */
  questionOrder?: CaseloadQuestionOrder | null;
}

/** The session's served questions in order, and whether each student's device shuffles them. */
export interface CaseloadQuestionOrder {
  questions: Pick<
    QuizPublicQuestion,
    'id' | 'stimulusIds' | 'modifiedStimulusIds' | 'modifiedLevel2'
  >[];
  shuffle: boolean;
  sections?: QuizSession['sections'];
}

/** One student on one Quiz or Writing assignment (C7 to C11). */
export interface CaseloadRunInput {
  teacherUid: string;
  rosterId: string;
  kind: SupportRunKind;
  sessionId: string;
  studentSourcedId: string;
}

/** The piece as the live view shows it. */
export type CaseloadRunWriting = Pick<
  WritingResponse,
  'status' | 'html' | 'summary' | 'supportAction'
>;

/** getCaseloadLiveV1: one student's work as it stands now. */
export interface CaseloadRunLive {
  kind: SupportRunKind;
  title: string;
  row: CaseloadWorkRow;
  /** The teacher ended the assignment. */
  ended: boolean;
  locked: boolean;
  paused: boolean;
  /** C25: the student can't begin until an adult presses Start. */
  waitingForStart?: boolean;
  timed: boolean;
  /** Epoch ms the clock runs out; null with no limit or while paused. */
  deadline: number | null;
  handRaised: boolean;
  tabWarnings: number;
  response: QuizResponse | CaseloadRunWriting | null;
  questions: QuizQuestion[] | null;
  questionOrder?: CaseloadQuestionOrder | null;
}

/** getCaseloadPaperCopyV1: the questions as this student is served them, without the key. */
export interface CaseloadPaperCopy {
  title: string;
  quizId: string;
  className: string;
  questions: QuizPublicQuestion[];
  stimuli: QuizStimulus[];
  override: Pick<
    StudentOverride,
    | 'hiddenOptionIdsByQuestion'
    | 'modifiedQuestions'
    | 'modificationLevel'
    | 'supports'
    | 'questionIds'
  >;
  studentVersions: StudentVersionServed;
  /** The student's row in the teacher's class list, which the printed sheet seats. */
  seat: {
    rosterId: string;
    studentId: string;
    firstName: string;
    lastName: string;
  };
}

export interface CaseloadRunSource {
  live: (
    input: CaseloadRunInput,
    withQuestions: boolean
  ) => Promise<CaseloadRunLive>;
  act: (
    input: CaseloadRunInput,
    action: SupportRunAction,
    minutes?: number
  ) => Promise<void>;
  paperCopy: (input: CaseloadRunInput) => Promise<CaseloadPaperCopy>;
  /** Saves the printed stack to the teacher's account, as the teacher's own print does. */
  savePaperCopy: (input: CaseloadRunInput, batch: PaperBatch) => Promise<void>;
}

const RUN_CALLABLE: Record<SupportRunAction, string> = {
  reopen: 'caseloadReopenV1',
  unlock: 'caseloadUnlockAttemptV1',
  pause: 'caseloadPauseAttemptV1',
  resume: 'caseloadPauseAttemptV1',
  end: 'caseloadEndAttemptV1',
  'add-time': 'caseloadAddTimeV1',
  start: 'caseloadStartAttemptV1',
};

export const callableCaseloadRun: CaseloadRunSource = {
  live: async (input, withQuestions) => {
    const call = httpsCallable<
      CaseloadRunInput & { withQuestions: boolean },
      CaseloadRunLive
    >(functions, 'getCaseloadLiveV1');
    return (await call({ ...input, withQuestions })).data;
  },
  act: async (input, action, minutes) => {
    const call = httpsCallable<
      CaseloadRunInput & { paused?: boolean; minutes?: number },
      { ok: true }
    >(functions, RUN_CALLABLE[action]);
    await call({
      ...input,
      ...(action === 'pause' || action === 'resume'
        ? { paused: action === 'pause' }
        : {}),
      ...(action === 'add-time' ? { minutes } : {}),
    });
  },
  paperCopy: async (input) => {
    const call = httpsCallable<CaseloadRunInput, CaseloadPaperCopy>(
      functions,
      'getCaseloadPaperCopyV1'
    );
    return (await call(input)).data;
  },
  savePaperCopy: async (input, batch) => {
    const call = httpsCallable<
      CaseloadRunInput & { batch: PaperBatch },
      { ok: true }
    >(functions, 'saveCaseloadPaperCopyV1');
    await call({ ...input, batch });
  },
};

/** getCaseloadNowV1: one attached student on one open piece of work, for the overview. */
export interface CaseloadNowRow {
  teacherUid: string;
  rosterId: string;
  classlinkClassId: string;
  className: string;
  studentSourcedId: string;
  kind: CaseloadKind;
  sessionId: string;
  title: string;
  dueAt: number | null;
  status: CaseloadRowStatus;
  answered: number | null;
  submittedAt: number | null;
  progress?: CaseloadProgress | null;
  activeAt?: number | null;
  locked: boolean;
  paused: boolean;
  waitingForStart: boolean;
  timed: boolean;
  /** Epoch ms the clock runs out; null with no limit or while paused. */
  deadline: number | null;
  handRaised: boolean;
}

/** One open session; a poll that names them skips the look across the school year. */
export interface CaseloadNowSession {
  teacherUid: string;
  kind: CaseloadKind;
  sessionId: string;
  createdAt: number | null;
}

export interface CaseloadNow {
  rows: CaseloadNowRow[];
  sessions: CaseloadNowSession[];
}

export const loadCaseloadNow = async (
  sessions?: CaseloadNowSession[]
): Promise<CaseloadNow> => {
  const call = httpsCallable<{ sessions?: CaseloadNowSession[] }, CaseloadNow>(
    functions,
    'getCaseloadNowV1'
  );
  return (await call(sessions ? { sessions } : {})).data;
};

/** Where the page gets its data; the dev harness swaps in fixtures. */
export interface CaseloadSource {
  loadCaseload: () => Promise<CaseloadClass[]>;
  /** `opening` marks the work as seen; polls pass false. */
  loadWork: (
    input: CaseloadWorkInput,
    opening: boolean
  ) => Promise<CaseloadWorkResult>;
  loadStudent: (studentSourcedId: string) => Promise<CaseloadStudentClass[]>;
  /** Every student's open work for the overview; absent means the live callable. */
  loadNow?: (sessions?: CaseloadNowSession[]) => Promise<CaseloadNow>;
  /** One student's activity log; absent means the live callable. */
  loadLog?: (studentSourcedId: string) => Promise<SupportStaffLogRow[]>;
  /** Support notes data; absent means the live callables and the writer's own Drive. */
  notes?: SupportNotesSource;
  notesUnread?: () => Promise<SupportNotesUnread>;
  /** Fixture decks on the dev harness, which can't reach Google. */
  agendaEmbedUrl?: (fileId: string) => string;
  /** Run controls and the live view; absent hides them (the run preview is off). */
  run?: CaseloadRunSource;
  /** Accommodations editor data; absent means the live callables. */
  accommodations?: {
    load: (studentSourcedId: string) => Promise<StaffSharedSets>;
    save: (input: SaveSharedInput) => Promise<void>;
    /** C25; absent hides the switch (the run preview is off). */
    setStartHold?: (input: SetStartHoldInput) => Promise<void>;
  };
  /** Student versions editor data; absent means the live callables. */
  studentVersions?: {
    questions: (
      input: StudentVersionQuestionsInput
    ) => Promise<StudentVersionQuestions>;
    calls: StudentVersionCalls;
  };
}

export interface StudentVersionQuestionsInput {
  teacherUid: string;
  classlinkClassId: string;
  sessionId: string;
  /** Returns this student's Modified version level too. */
  studentSourcedId?: string;
}

/** The prompts of the copy frozen at assign time, without the key. */
export interface StudentVersionQuestions {
  quizId: string;
  questions: {
    id: string;
    text: string;
    levelText?: { 1?: string; 2?: string };
  }[];
  /** The student's Modified version; 0 is the class wording. */
  level?: 0 | 1 | 2;
}

export async function loadStudentVersionQuestions(
  input: StudentVersionQuestionsInput
): Promise<StudentVersionQuestions> {
  const call = httpsCallable<
    StudentVersionQuestionsInput,
    StudentVersionQuestions
  >(functions, 'getStudentVersionQuestionsV1');
  return (await call(input)).data;
}

/** True when the caller is anyone's Support staff this school year. */
export async function getHasCaseload(): Promise<boolean> {
  const call = httpsCallable<Record<string, never>, { hasCaseload: boolean }>(
    functions,
    'getSupportStaffStatusV1'
  );
  return (await call({})).data.hasCaseload === true;
}

export const callableCaseloadSource: CaseloadSource = {
  loadCaseload: async () => {
    const call = httpsCallable<
      Record<string, never>,
      { classes: CaseloadClass[] }
    >(functions, 'getCaseloadV1');
    return (await call({})).data.classes;
  },
  loadStudent: async (studentSourcedId) => {
    const call = httpsCallable<
      { studentSourcedId: string },
      { classes: CaseloadStudentClass[] }
    >(functions, 'getCaseloadStudentV1', { timeout: 120_000 });
    return (await call({ studentSourcedId })).data.classes;
  },
  loadWork: async (input, opening) => {
    const call = httpsCallable<
      CaseloadWorkInput & { opening: boolean },
      CaseloadWorkResult
    >(functions, 'getCaseloadWorkV1');
    return (await call({ ...input, opening })).data;
  },
};

/** "Last, First"; a student ClassLink can't name shows as "Student". */
export function caseloadStudentName(s: CaseloadStudent | undefined): string {
  if (!s) return 'Student';
  const last = s.familyName.trim();
  const first = s.givenName.trim();
  if (last && first) return `${last}, ${first}`;
  return last || first || 'Student';
}

export function compareCaseloadStudents(
  a: CaseloadStudent,
  b: CaseloadStudent
): number {
  return caseloadStudentName(a).localeCompare(
    caseloadStudentName(b),
    undefined,
    { sensitivity: 'base' }
  );
}

const DATE = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
});
const DATE_TIME = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

/** One short line under a work row: when it opens if scheduled, else when it is due. */
export function caseloadWorkWhen(
  item: Pick<CaseloadWorkItem, 'openAt' | 'dueAt'>,
  now: number
): string {
  if (item.openAt !== null && item.openAt > now)
    return `Opens ${DATE.format(item.openAt)}`;
  if (item.dueAt !== null) return `Due ${DATE.format(item.dueAt)}`;
  return '';
}

export const formatCaseloadTime = (ms: number): string => DATE_TIME.format(ms);
