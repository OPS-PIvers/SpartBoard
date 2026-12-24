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

export interface CaseloadStudentWork extends Omit<
  CaseloadWorkItem,
  'studentIds'
> {
  closed: boolean;
  session?: Record<string, unknown>;
  pointer?: Record<string, unknown> | null;
  status: CaseloadRowStatus;
  percent: number | null;
  awaitingGrade: boolean;
  submittedAt: number | null;
  attemptLimit?: number | null;
  attemptsUsed?: number;
  retakeBlocked?: true;
}

export interface CaseloadStudentClass {
  teacherUid: string;
  teacherName: string;
  rosterId: string;
  classlinkClassId: string;
  className: string;
  classPage: Record<string, unknown> | null;
  work: CaseloadStudentWork[];
}

export const CASELOAD_STUDENT_KEY = 'caseload-student';

export const caseloadClassKey = (c: { teacherUid: string; rosterId: string }) =>
  `${c.teacherUid}/${c.rosterId}`;

export interface CaseloadRailStudent extends CaseloadStudent {
  classes: CaseloadClass[];
  hasNew: boolean;
}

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
  skipQuestions?: boolean;
  studentSourcedId?: string;
}

export type CaseloadRowStatus = 'notStarted' | 'inProgress' | 'done';

export interface CaseloadProgress {
  unit: 'answered' | 'mastered' | 'slides' | 'words';
  done: number;
  total: number | null;
  buckets?: {
    new: number;
    learning: number;
    familiar: number;
    mastered: number;
  };
}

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
  progress?: CaseloadProgress | null;
  activeAt?: number | null;
  response: QuizResponse | null;
  detail?: CaseloadDetailItem[] | null;
}

export interface CaseloadWorkResult {
  kind: CaseloadKind;
  sessionId: string;
  title: string;
  dueAt: number | null;
  rows: CaseloadWorkRow[];
  answersShown: boolean;
  questions: QuizQuestion[] | null;
  questionOrder?: CaseloadQuestionOrder | null;
}

export interface CaseloadQuestionOrder {
  questions: Pick<
    QuizPublicQuestion,
    'id' | 'stimulusIds' | 'modifiedStimulusIds' | 'modifiedLevel2'
  >[];
  shuffle: boolean;
  sections?: QuizSession['sections'];
}

export interface CaseloadRunInput {
  teacherUid: string;
  rosterId: string;
  kind: SupportRunKind;
  sessionId: string;
  studentSourcedId: string;
}

export type CaseloadRunWriting = Pick<
  WritingResponse,
  'status' | 'html' | 'summary' | 'supportAction'
>;

export interface CaseloadRunLive {
  kind: SupportRunKind;
  title: string;
  row: CaseloadWorkRow;
  ended: boolean;
  locked: boolean;
  paused: boolean;
  waitingForStart?: boolean;
  timed: boolean;
  deadline: number | null;
  handRaised: boolean;
  tabWarnings: number;
  response: QuizResponse | CaseloadRunWriting | null;
  questions: QuizQuestion[] | null;
  questionOrder?: CaseloadQuestionOrder | null;
}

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
  deadline: number | null;
  handRaised: boolean;
}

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
  sessions?: CaseloadNowSession[],
  justAssigned = false
): Promise<CaseloadNow> => {
  const call = httpsCallable<
    { sessions?: CaseloadNowSession[]; justAssigned?: true },
    CaseloadNow
  >(functions, 'getCaseloadNowV1');
  return (
    await call(
      sessions
        ? { sessions, ...(justAssigned ? { justAssigned: true } : {}) }
        : {}
    )
  ).data;
};

export interface CaseloadSource {
  loadCaseload: () => Promise<CaseloadClass[]>;
  loadWork: (
    input: CaseloadWorkInput,
    opening: boolean
  ) => Promise<CaseloadWorkResult>;
  loadStudent: (studentSourcedId: string) => Promise<CaseloadStudentClass[]>;
  loadNow?: (
    sessions?: CaseloadNowSession[],
    justAssigned?: boolean
  ) => Promise<CaseloadNow>;
  loadLog?: (studentSourcedId: string) => Promise<SupportStaffLogRow[]>;
  notes?: SupportNotesSource;
  notesUnread?: () => Promise<SupportNotesUnread>;
  agendaEmbedUrl?: (fileId: string) => string;
  run?: CaseloadRunSource;
  accommodations?: {
    load: (studentSourcedId: string) => Promise<StaffSharedSets>;
    save: (input: SaveSharedInput) => Promise<void>;
    setStartHold?: (input: SetStartHoldInput) => Promise<void>;
  };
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
  studentSourcedId?: string;
}

export interface StudentVersionQuestions {
  quizId: string;
  questions: {
    id: string;
    text: string;
    levelText?: { 1?: string; 2?: string };
  }[];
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
