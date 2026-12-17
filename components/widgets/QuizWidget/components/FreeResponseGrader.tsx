/**
 * FreeResponseGrader — one grading queue for every Free Response answer,
 * typed or spoken, walked either question-by-question or student-by-student.
 *
 * Grades save themselves: a complete grade is written the moment it is
 * complete, a partial one is banked when the teacher moves on, and a quick
 * fill on the Next button shows the grader is about to advance. Grades key
 * per slot through `gradingKey`; an unsuffixed key is the typed answer or the
 * primary recording slot, so nothing already in `grading` changes meaning.
 */

import { TextAreaField } from '@/components/common/TextField';
import { Button } from '@/components/common/Button';
import { ToggleRow } from '@/components/common/ToggleRow';
import { Modal } from '@/components/common/Modal';
import { useAllWindows } from '@/components/common/portalRoot';
import { isTextEntryTarget } from '@/utils/domHelpers';
import { promptLabel } from '@/utils/quizPromptText';
import { QuestionAudioButton } from '@/components/quiz/QuestionAudioButton';
import { PromptText } from '@/components/common/PromptText';
import { TabExitsPopover } from '@/components/common/TabExitsPopover';
import { InputSignalsBadge } from '@/components/common/InputSignalsPopover';
import React, {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { ResponseQuotesFrame, ShowQuotesButton } from './ResponseQuotesFrame';
import { hasPassageQuotes } from '@/utils/quizQuotes';
import {
  AlertCircle,
  Ban,
  Check,
  CheckCircle2,
  Highlighter,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileScan,
  History,
  Mic,
  MicOff,
  Monitor,
  MousePointerClick,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pencil,
  PenTool,
  Plus,
  ShieldAlert,
  Undo2,
} from 'lucide-react';
import {
  type ArtifactSlot,
  type PaperImageMarkup,
  type PaperMarkupItem,
  type PaperPrivateAnswer,
  type PaperPrivateStatus,
  type QuizData,
  type QuizQuestion,
  type QuizResponse,
  type QuizResponseAnswer,
  type QuizResponseBackTranslation,
  type Rubric,
  type StudentOverride,
  type WrittenAnswerAnnotation,
  type WrittenAnswerGrade,
  type WrittenAnswerRubricScore,
  isFreeResponseType,
} from '@/types';
import { NOT_CHOSEN } from '@/types';
import type { QuizSessionSection } from '@/types';
import { overAnsweredResponseSections } from '@/utils/quizSections';
import {
  countedChoiceSections,
  type SaveCountedChoices,
} from '@/utils/quizCountedChoices';
import { CountedChoicesPicker } from './results/CountedChoicesPicker';
import { EditorModalShell } from '@/components/common/EditorModalShell';
import {
  WidgetAccentContext,
  useWidgetAccent,
} from '@/components/common/widgetAccentContext';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { AuthContext } from '@/context/AuthContextValue';
import { useDialog } from '@/context/useDialog';
import { sanitizeQuizResponse } from '@/utils/security';
import { countWordsCached } from '@/utils/wordCount';
import { wordCounterLabel, wordLimitStatus } from '@/utils/wordLimit';
import { highlightClass, htmlToPlainText } from '@/utils/writtenAnnotations';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { rubricScoresToScore } from '@/utils/rubricPoints';
import {
  resolveRubricForResponse,
  stimulusIdsForResponse,
} from '@/utils/rubricOverrideResolution';
import {
  collectMediaSlots,
  gradingKey,
  isSlotExcused,
  resolveSlotState,
  selectGradedTake,
  takeUnplayableReason,
  type MediaGradingSlot,
} from '@/utils/mediaGrading';
import type { TakeUrlResolver } from '@/utils/quizMediaPlayback';
import { canAccessQuizWhiteboardResponse } from '@/utils/quizMediaAccess';
import { resolveStimuli } from '@/utils/quizStimuli';
import { CollapsibleStimuli } from '@/components/quiz/QuizStimulusView';
import {
  hasSubmittedContent,
  isWrittenAnswerAwaitingGrade,
} from '@/hooks/useQuizSession';
import {
  buildGradeFromDraft,
  clampPoints,
  isGradeComplete,
  parsePoints,
  type Adjudication,
  type GradeDraft,
  type GradeDraftContext,
} from '@/utils/gradeDraft';
import {
  buildTraversal,
  collectStudents,
  findPosition,
  nextUngraded,
  type GraderMode,
  type TraversalQuestion,
  type TraversalTarget,
} from '@/utils/gradeTraversal';
import { useGradeWriteQueue } from '@/hooks/useGradeWriteQueue';
import { isBackTranslatableLocale } from '@/utils/backTranslationHash';
import { AnnotatedResponseView } from './AnnotatedResponseView';
import { CopyTextButton } from './CopyTextButton';
import { AnswerWritingPlayback } from '@/components/common/WritingPlayback';
import { useAnswerWritingLog } from '@/hooks/useWritingPlayback';
import { BackTranslationPanel } from './BackTranslationPanel';
import { AudioAnnotatedResponseView } from './AudioAnnotatedResponseView';
import { WhiteboardAnnotatedResponseView } from './WhiteboardAnnotatedResponseView';
import { RubricScoringPanel } from './RubricScoringPanel';
import { RubricBuilderPanel } from './RubricBuilderPanel';
import { useForgetOpenCriteriaOnUnmount } from '@/hooks/useRubricOpenCriteriaMemory';
import { RubricStrandPills } from './RubricStrandChips';
import { CommentBankInsert, CommentBankPills } from './CommentBankControls';
import {
  CommentBankContext,
  useTeacherCommentBank,
} from '@/hooks/useCommentBank';
import { bankTagLabel } from '@/utils/commentBank';
import { PaperCropPanel } from '@/components/quiz/paper/PaperCropPanel';
import { PaperScoreNote } from './PaperScoreNote';
import { PaperScanPanel } from '@/components/quiz/paper/PaperScanPanel';
import { PaperBubbleFix } from '@/components/quiz/paper/PaperBubbleFix';
import { usePaperQuestionScan } from '@/components/quiz/paper/usePaperQuestionScan';
import { useKeptPageLoader } from '@/hooks/useKeptPageLoader';
import type { KeptPageLoader } from '@/utils/paperPageFetch';
import {
  paperRubricScores,
  resolvePaperRubric,
  rubricMatchesPaper,
} from '@/utils/paperRubricGrade';
import {
  handwritingArtifact,
  isPaperFibOwed,
  isPaperWrittenAnswer,
} from '@/utils/paperWritten';
import { gradeQuestionForResponse } from '@/utils/quizQuestionStats';
import type { FibGradingContext } from '@/utils/quizFibAnswers';
import {
  paperPrivateKey,
  type PaperCropResolver,
  type PaperWrittenActions,
} from '@/utils/paperCropFetch';
import { getPaperBatch } from '@/utils/paperBatchStore';
import {
  paperSeatOf,
  usePaperAnswerBox,
  type PaperBatchLoader,
} from '@/components/quiz/paper/markup/usePaperAnswerBox';
import {
  imageMarkupForSave,
  markupItemsEqual,
} from '@/components/quiz/paper/markup/markupGeometry';
import {
  useBankMarkupComments,
  useSavedMarkupComments,
} from '@/components/quiz/paper/markup/useSavedMarkupComments';
import { StatusBadge } from '@/components/common/StatusBadge';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Select } from '@/components/common/Select';
import { IconButton } from '@/components/common/IconButton';
import { Spinner } from '@/components/common/Spinner';

const RAIL_NAME_COLLATOR = new Intl.Collator(undefined, {
  sensitivity: 'base',
  numeric: true,
});

export const ADVANCE_DELAY_MS = 900;
export const POINTS_IDLE_MS = 1500;
export const REEDIT_DEBOUNCE_MS = 800;
const ALL_GRADED_PILL_MS = 2000;

/** One gradeable thing for one student on the active question. */
/** `blank`: a submitted student who left this question unanswered; listed so the teacher can score it. */
type GradeTarget =
  | {
      kind: 'text';
      key: string;
      entry: QuizResponseAnswer;
      grade?: WrittenAnswerGrade;
      blank?: boolean;
    }
  | { kind: 'media'; key: string; slot: MediaGradingSlot; blank?: boolean };

/** A submitted student was served this question, so an empty answer is theirs to be scored on. */
const owesAnswer = (response: QuizResponse, question: QuizQuestion) =>
  response.status === 'completed' &&
  isFreeResponseType(question.type) &&
  (!response.servedQuestionIds ||
    response.servedQuestionIds.includes(question.id));

/** A blank row on a scanned paper sheet: listed with auto scores so the teacher can check the scan and score it. */
const owesPaperRow = (response: QuizResponse, question: QuizQuestion) =>
  response.status === 'completed' &&
  !!response.paperBatchId &&
  !isFreeResponseType(question.type) &&
  question.type !== 'FIB' &&
  !question.recording &&
  (!response.servedQuestionIds ||
    response.servedQuestionIds.includes(question.id));

interface QueueRow {
  response: QuizResponse;
  responseKey: string | undefined;
  targets: GradeTarget[];
  /** An extra answer in a choose-N section that doesn't count; shown so the teacher can swap it in. */
  notCounted?: boolean;
}

/** Which control last touched the draft; decides when the write happens. */
type EditSource =
  | 'none'
  | 'rubric'
  | 'points'
  | 'comment'
  | 'annotations'
  | 'pin'
  | 'adjudication'
  | 'markup';

export interface FreeResponseGraderProps {
  quiz: QuizData;
  responses: QuizResponse[];
  displayNameByResponseKey?: Map<string, string>;
  teacherUid: string;
  /** Plays archived takes; when omitted, spoken questions stay out of the queue. */
  resolveTakeUrl?: TakeUrlResolver;
  /** Persists one slot's grade; `key` is already composite. `attempt` names an earlier attempt's saved copy. */
  onSaveGrade: (
    responseKey: string,
    key: string,
    grade: WrittenAnswerGrade,
    attempt?: number
  ) => Promise<void>;
  /** Removes one slot's grade entirely; backs the "Undo excuse" control. */
  onClearGrade?: (
    responseKey: string,
    key: string,
    attempt?: number
  ) => Promise<void>;
  /** Caches one back-translation on the response; omit to hide the control. */
  onSaveBackTranslation?: (
    responseKey: string,
    hash: string,
    entry: QuizResponseBackTranslation
  ) => Promise<void>;
  /** Per-student overrides keyed by namespaced `StudentTargetRef` (M17 §5 C4). */
  overridesBySourcedId?: Record<string, StudentOverride> | null;
  /** `studentUid` -> namespaced `StudentTargetRef` key, from `useAssignmentPseudonyms`. */
  targetRefKeyByStudentUid?: Map<string, string>;
  /** Grading order to open in; the header toggle changes it and reports back. */
  graderMode?: GraderMode;
  onGraderModeChange?: (mode: GraderMode) => void;
  /** Whether a finished grade moves the grader on by itself. */
  autoAdvance?: boolean;
  onAutoAdvanceChange?: (enabled: boolean) => void;
  /** Saves a rubric edited from the full rubric table; omitted keeps the table read-only. */
  onSaveRubric?: (rubric: Rubric) => Promise<void>;
  /** Attaches a rubric to a written question that has none; omitted hides Attach rubric. */
  onAttachRubric?: (questionId: string, rubric: Rubric) => Promise<void>;
  /** Open on this student's answer to this question instead of the first in the queue. */
  initialTarget?: { questionId: string; responseKey: string; attempt?: number };
  /** Every attempt of each student who has more than one, oldest first, the last being the live response. */
  attemptsByResponseKey?: ReadonlyMap<string, readonly QuizResponse[]>;
  /** PLC norming flag under the answer; omitted when the quiz isn't PLC-shared or the flag is off. */
  renderNormingFlag?: (answer: {
    responseKey: string;
    questionId: string;
    slot: ArtifactSlot;
    isAudio: boolean;
  }) => React.ReactNode;
  /** An Upload audio button for a recording answer; omit to hide it. */
  renderUploadAudio?: (answer: {
    responseKey: string;
    questionId: string;
  }) => React.ReactNode;
  /** Extra notes under the answer, such as Writing's partner comments. */
  renderAnswerNotes?: (answer: {
    responseKey: string;
    questionId: string;
  }) => React.ReactNode;
  /** Paper written answers: teacher-only transcription records keyed by `paperPrivateKey`. */
  paperPrivate?: ReadonlyMap<string, PaperPrivateAnswer>;
  /** Loads handwriting crops; paper answers show no crop when omitted. */
  resolvePaperCrop?: PaperCropResolver;
  paperActions?: PaperWrittenActions;
  onConnectDrive?: () => void;
  sessionId?: string;
  /** Reads a printed stack for its page maps; defaults to the teacher's Firestore copy. */
  loadPaperBatch?: PaperBatchLoader;
  /** Reads a kept scan page; defaults to Drive, then the session callable. */
  loadKeptPage?: KeptPageLoader;
  /** Class filter shared with the results view; hidden with fewer than two classes. */
  classFilter?: string;
  classOptions?: readonly string[];
  onClassFilterChange?: (next: string) => void;
  /** The session's sections and the save for which answers count; absent hides extra answers. */
  countedChoices?: {
    sections: readonly QuizSessionSection[];
    onSave: SaveCountedChoices;
  };
  /** Earlier attempt being graded (its saved copy's number); reads that attempt's writing playback. */
  attemptNumber?: number;
  /** Writing reuses this grader: its own title, step wording, comments-only mode, Excuse and Return buttons. */
  title?: string;
  labels?: GraderLabels;
  scoreless?: boolean;
  allowExcuse?: boolean;
  /** Header and selection color; defaults to the opening widget's color, else Quiz's. */
  headerAccent?: string;
  /** Lists auto-scored answers too, so the teacher can change their score (D6). */
  overrideAutoScores?: boolean;
  /** Quiz's translated FIB keys and modified copies, so Auto score matches Results. */
  fibGrading?: FibGradingContext | null;
  renderFooterActions?: (ctx: GraderFooterContext) => React.ReactNode;
  /** Replaces answer playback with the caller's own record (Writing's), behind the same toggle. */
  writingRecord?: GraderWritingRecord;
  onClose: () => void;
}

export interface GraderWritingRecord {
  label: string;
  anchor: Record<string, string>;
  render: (ctx: {
    responseKey: string;
    questionId: string | undefined;
  }) => React.ReactNode;
}

export interface GraderLabels {
  questionLabel?: string;
  questionStep?: (index: number, total: number, responseKey?: string) => string;
  modeQuestion?: string;
}

const GraderFooterSlot: React.FC<
  GraderFooterContext & {
    render: (ctx: GraderFooterContext) => React.ReactNode;
  }
> = ({ render, ...ctx }) => <>{render(ctx)}</>;

export interface GraderFooterContext {
  responseKey: string | undefined;
  questionId: string | undefined;
  /** Writes the open grade and every queued one; false when any write failed. */
  flush: () => Promise<boolean>;
}

/** Marks drawn on an answer that has no score yet. */
interface UnsavedMarkup {
  responseKey: string;
  questionId: string;
  items: PaperMarkupItem[];
}

const responseKeyOf = (r: QuizResponse) => r._responseKey ?? r.studentUid;

/** One attempt a student can be graded on; `earlier` means its saved copy, not the live response. */
interface GradableAttempt {
  n: number;
  earlier: boolean;
  hasWork: boolean;
}

// A doc id never holds a slash, so an earlier attempt's queue key can't collide with a live one.
const ATTEMPT_WRITE_SEP = '/attempt/';
const attemptWriteKey = (responseKey: string, attempt: number | undefined) =>
  attempt === undefined
    ? responseKey
    : `${responseKey}${ATTEMPT_WRITE_SEP}${attempt}`;
const parseAttemptWriteKey = (
  writeKey: string
): { responseKey: string; attempt: number | undefined } => {
  const at = writeKey.lastIndexOf(ATTEMPT_WRITE_SEP);
  if (at < 0) return { responseKey: writeKey, attempt: undefined };
  return {
    responseKey: writeKey.slice(0, at),
    attempt: Number(writeKey.slice(at + ATTEMPT_WRITE_SEP.length)),
  };
};

const targetSlot = (target: GradeTarget): ArtifactSlot =>
  target.kind === 'media' ? target.slot.slot : 'primary';

const targetGrade = (target: GradeTarget): WrittenAnswerGrade | undefined =>
  target.kind === 'media' ? target.slot.grade : target.grade;

/** An auto-scored answer the teacher may override (D6); an unread paper blank is graded as written. */
const isOverrideTarget = (
  question: Pick<QuizQuestion, 'type' | 'recording'>,
  target: GradeTarget
) =>
  !isFreeResponseType(question.type) &&
  !question.recording &&
  !(target.kind === 'text' && isPaperFibOwed(target.entry));

/** Graded means a grade exists and no rubric criterion is still open; a blank paper box is a 0. */
const targetIsGraded = (question: QuizQuestion, target: GradeTarget) => {
  // An auto score is already a grade; an override only replaces it.
  if (isOverrideTarget(question, target)) return true;
  const grade = targetGrade(target);
  // Nothing to grade on a blank answer until the teacher chooses to score it.
  if (target.blank && !grade) return true;
  if (!grade)
    return target.kind === 'text' && target.entry.paperTranscript === 'blank';
  return !isWrittenAnswerAwaitingGrade(question, '', grade);
};

/** One vocabulary for a target's state — the header badge and the rail agree. */
const RAIL_COLLAPSED_KEY = 'spart:freeResponseGrader:railCollapsed';

const readRailCollapsed = (): boolean => {
  try {
    return window.localStorage.getItem(RAIL_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
};

const PANE_WIDTHS_KEY = 'spart:freeResponseGrader:paneWidths';
const MIN_PANE_PX = 180;
const PANE_KEY_STEP_PX = 16;
// The score pane can grow wider so a rubric's levels fit side by side.
const paneMaxFraction = (pane: keyof PaneWidths) =>
  pane === 'score' ? 0.6 : 0.45;

type PaneWidths = { list: number | null; score: number | null };

const readPaneWidths = (): PaneWidths => {
  try {
    const raw = JSON.parse(
      window.localStorage.getItem(PANE_WIDTHS_KEY) ?? '{}'
    ) as Partial<PaneWidths>;
    const ok = (v: unknown) =>
      typeof v === 'number' && Number.isFinite(v) ? v : null;
    return { list: ok(raw.list), score: ok(raw.score) };
  } catch {
    return { list: null, score: null };
  }
};

const writePaneWidths = (widths: PaneWidths): void => {
  try {
    window.localStorage.setItem(PANE_WIDTHS_KEY, JSON.stringify(widths));
  } catch {
    // Storage blocked; the widths just won't be remembered.
  }
};

const writeRailCollapsed = (collapsed: boolean): void => {
  try {
    window.localStorage.setItem(RAIL_COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch {
    // Storage blocked (private window); the rail just won't remember.
  }
};

const SCORE_COLLAPSED_KEY = 'spart:freeResponseGrader:scoreCollapsed';

const readScoreCollapsed = (): boolean => {
  try {
    return window.localStorage.getItem(SCORE_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
};

const writeScoreCollapsed = (collapsed: boolean): void => {
  try {
    window.localStorage.setItem(SCORE_COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch {
    // Storage blocked; the panel just won't remember.
  }
};

const PAPER_CHIP: Record<Exclude<PaperPrivateStatus, 'done'>, string> = {
  pending: 'bg-slate-200 text-slate-700',
  failed: 'bg-brand-red-lighter/50 text-brand-red-dark',
  'over-quota': 'bg-amber-100 text-amber-800',
  blank: 'bg-slate-200 text-slate-700',
  image: 'bg-slate-200 text-slate-700',
};

const targetVocabulary = (
  target: GradeTarget | undefined,
  paperStatus?: PaperPrivateStatus,
  autoScored?: boolean
): { key: string; chip: string } => {
  if (autoScored && target?.kind === 'text') {
    return target.grade?.override
      ? {
          key: 'quizMediaResponse.grading.state.overridden',
          chip: 'bg-emerald-100 text-emerald-700',
        }
      : {
          key: 'quizMediaResponse.grading.state.auto-scored',
          chip: 'bg-slate-200 text-slate-600',
        };
  }
  if (target?.blank && !targetGrade(target)) {
    return {
      key: 'quizMediaResponse.grading.state.not-attempted',
      chip: 'bg-slate-200 text-slate-600',
    };
  }
  if (target?.kind === 'media' && isSlotExcused(target.slot)) {
    return {
      key: 'quizMediaResponse.grading.state.excused',
      chip: 'bg-slate-200 text-slate-700',
    };
  }
  if (target?.kind === 'text' && !target.grade) {
    const status = paperStatus ?? target.entry.paperTranscript;
    if (status && status !== 'done') {
      return {
        key: `quizMediaResponse.grading.state.paper-${status}`,
        chip: PAPER_CHIP[status],
      };
    }
  }
  const state = !target
    ? 'not-attempted'
    : target.kind === 'media'
      ? resolveSlotState(target.slot)
      : target.grade
        ? 'scored'
        : 'awaiting-grade';
  return {
    key: `quizMediaResponse.grading.state.${state}`,
    chip:
      state === 'scored'
        ? 'bg-emerald-100 text-emerald-700'
        : state === 'awaiting-grade'
          ? 'bg-amber-100 text-amber-700'
          : 'bg-slate-200 text-slate-600',
  };
};

const NOT_COUNTED_VOCABULARY = {
  key: 'quizMediaResponse.grading.state.not-counted',
  chip: 'bg-slate-200 text-slate-600',
};

const strandTagsEqual = (
  a: WrittenAnswerAnnotation['rubricCriteria'],
  b: WrittenAnswerAnnotation['rubricCriteria']
): boolean => {
  const left = a ?? [];
  const right = b ?? [];
  if (left.length !== right.length) return false;
  return left.every(
    (t, i) => t.criterionId === right[i].criterionId && t.name === right[i].name
  );
};

const bankTagsEqual = (
  a: WrittenAnswerAnnotation['bankComments'],
  b: WrittenAnswerAnnotation['bankComments']
): boolean => {
  const left = a ?? [];
  const right = b ?? [];
  return (
    left.length === right.length &&
    left.every(
      (t, i) => t.itemId === right[i].itemId && t.name === right[i].name
    )
  );
};

const annotationListsEqual = (
  a: WrittenAnswerAnnotation[],
  b: WrittenAnswerAnnotation[] | undefined
): boolean => {
  const right = b ?? [];
  if (a.length !== right.length) return false;
  const byId = new Map(right.map((x) => [x.id, x]));
  return a.every((x) => {
    const y = byId.get(x.id);
    return (
      !!y &&
      x.from === y.from &&
      x.to === y.to &&
      (x.highlightColor ?? 'yellow') === (y.highlightColor ?? 'yellow') &&
      (x.comment ?? '') === (y.comment ?? '') &&
      strandTagsEqual(x.rubricCriteria, y.rubricCriteria) &&
      bankTagsEqual(x.bankComments, y.bankComments) &&
      x.authorUid === y.authorUid
    );
  });
};

const rubricScoreListsEqual = (
  a: WrittenAnswerRubricScore[],
  b: WrittenAnswerRubricScore[] | undefined
): boolean => {
  const right = b ?? [];
  if (a.length !== right.length) return false;
  const byCriterion = new Map(right.map((x) => [x.criterionId, x]));
  return a.every((x) => {
    const y = byCriterion.get(x.criterionId);
    return (
      !!y &&
      x.levelId === y.levelId &&
      x.points === y.points &&
      (x.note ?? '') === (y.note ?? '')
    );
  });
};

const adjudicationOf = (grade: WrittenAnswerGrade | undefined): Adjudication =>
  !grade
    ? 'none'
    : grade.excused
      ? 'excuse'
      : grade.overallComment?.trim()
        ? 'substitute'
        : 'blank';

const draftFromGrade = (grade: WrittenAnswerGrade | undefined): GradeDraft => ({
  pointsInput: grade ? String(grade.pointsAwarded) : '',
  comment: grade?.overallComment ?? '',
  annotations: grade?.annotations ?? [],
  rubricScores: grade?.rubricScores ?? [],
  pinnedTakeIndex: grade?.gradedTakeIndex ?? null,
  adjudication: adjudicationOf(grade),
});

/** Every student with something to grade on this question. */
function buildQueue(
  question: QuizQuestion | undefined,
  responses: QuizResponse[],
  sections?: readonly QuizSessionSection[],
  overrideAuto = false
): QueueRow[] {
  if (!question) return [];
  const rows: QueueRow[] = [];
  for (const response of responses) {
    // A question left out of a choose-N section is never graded (E14), but an extra answer stays in view.
    if (response[NOT_CHOSEN]?.includes(question.id)) {
      const extra = sections
        ? overAnsweredResponseSections(response, sections).some((o) =>
            o.answeredIds.includes(question.id)
          )
        : false;
      const entry = extra
        ? response.answers.find((a) => a.questionId === question.id)
        : undefined;
      if (entry && !question.recording) {
        rows.push({
          response,
          responseKey: responseKeyOf(response),
          notCounted: true,
          targets: [
            {
              kind: 'text',
              key: question.id,
              entry: { ...entry, unresponded: undefined },
              grade: response.grading?.[question.id],
            },
          ],
        });
      }
      continue;
    }
    let targets: GradeTarget[];
    if (question.recording) {
      const slots = collectMediaSlots(question, response);
      const answered = slots.some(
        (s) => s.takes.length > 0 || s.captureUnavailable
      );
      if (!answered && owesAnswer(response, question)) {
        // Nothing recorded: the teacher decides how it counts, as with a failed capture.
        const key = gradingKey(question.id, 'primary');
        targets = [
          {
            kind: 'media',
            key,
            blank: true,
            slot: {
              questionId: question.id,
              slot: 'primary',
              key,
              takes: [],
              captureUnavailable: true,
              unavailableReason: 'no-response',
              grade: slots.find((s) => s.slot === 'primary')?.grade,
            },
          },
        ];
      } else {
        targets = slots.map((slot) => ({
          kind: 'media',
          key: slot.key,
          slot,
        }));
      }
    } else {
      const entry = response.answers.find(
        (a) => a.questionId === question.id && !a.unresponded
      );
      const grade = response.grading?.[question.id];
      // A paper box is owed a look even before its transcript lands (D32).
      const answered =
        !!entry &&
        (hasSubmittedContent(entry.answer ?? '') ||
          isPaperWrittenAnswer(entry));
      // Fill in the blank is graded here only while its paper box is unread.
      targets =
        question.type === 'FIB'
          ? entry && (isPaperFibOwed(entry) || (overrideAuto && answered))
            ? [{ kind: 'text', key: question.id, entry, grade }]
            : []
          : answered ||
              grade ||
              owesAnswer(response, question) ||
              (overrideAuto && owesPaperRow(response, question))
            ? [
                {
                  kind: 'text',
                  key: question.id,
                  entry: entry ?? {
                    questionId: question.id,
                    answer: '',
                    answeredAt: 0,
                  },
                  grade,
                  ...(answered ? {} : { blank: true }),
                },
              ]
            : [];
    }
    if (targets.length > 0) {
      rows.push({ response, responseKey: responseKeyOf(response), targets });
    }
  }
  return rows;
}

/** Question and rail indexes that land on `target`; 0/0 when it isn't in a queue. */
function initialIndexes(
  questions: QuizQuestion[],
  responses: QuizResponse[],
  mode: GraderMode,
  target: { questionId: string; responseKey: string } | undefined,
  overrideAuto = false
): { questionIdx: number; studentIdx: number } {
  const questionIdx = target
    ? questions.findIndex((q) => q.id === target.questionId)
    : -1;
  if (!target || questionIdx < 0) {
    // With auto scores listed, open on the first question still owed a grade.
    const owed = overrideAuto
      ? questions.findIndex((q) =>
          buildQueue(q, responses, undefined, true).some((row) =>
            row.targets.some((x) => !targetIsGraded(q, x))
          )
        )
      : -1;
    return { questionIdx: Math.max(0, owed), studentIdx: 0 };
  }
  let keys: (string | undefined)[];
  if (mode === 'question') {
    keys = buildQueue(
      questions[questionIdx],
      responses,
      undefined,
      overrideAuto
    ).map((r) => r.responseKey);
  } else {
    const seen = new Set<string | undefined>();
    keys = [];
    for (const q of questions) {
      for (const row of buildQueue(q, responses, undefined, overrideAuto)) {
        if (seen.has(row.responseKey)) continue;
        seen.add(row.responseKey);
        keys.push(row.responseKey);
      }
    }
  }
  return {
    questionIdx,
    studentIdx: Math.max(0, keys.indexOf(target.responseKey)),
  };
}

// Every dialog the grader opens takes one color: the caller's, the opening widget's, else Quiz's.
export const FreeResponseGrader: React.FC<FreeResponseGraderProps> = (
  props
) => {
  const widgetAccent = useWidgetAccent();
  const accent =
    props.headerAccent ?? widgetAccent ?? LIBRARY_HEADER_ACCENTS.quiz;
  const commentBank = useTeacherCommentBank();
  return (
    <WidgetAccentContext value={accent}>
      <CommentBankContext value={commentBank}>
        <FreeResponseGraderBody {...props} headerAccent={accent} />
      </CommentBankContext>
    </WidgetAccentContext>
  );
};

const FreeResponseGraderBody: React.FC<FreeResponseGraderProps> = ({
  quiz,
  responses: liveResponses,
  attemptsByResponseKey,
  displayNameByResponseKey,
  teacherUid,
  resolveTakeUrl,
  onSaveGrade,
  onClearGrade,
  onSaveBackTranslation,
  overridesBySourcedId,
  targetRefKeyByStudentUid,
  graderMode = 'question',
  onGraderModeChange,
  autoAdvance = true,
  onAutoAdvanceChange,
  onSaveRubric,
  onAttachRubric,
  initialTarget,
  renderNormingFlag,
  renderAnswerNotes,
  paperPrivate: paperPrivateProp,
  resolvePaperCrop: resolvePaperCropProp,
  paperActions: paperActionsProp,
  renderUploadAudio,
  onConnectDrive,
  sessionId,
  loadPaperBatch,
  loadKeptPage,
  classFilter = 'all',
  classOptions = [],
  onClassFilterChange,
  countedChoices: countedChoicesProp,
  attemptNumber,
  title,
  labels,
  scoreless = false,
  allowExcuse = false,
  headerAccent,
  overrideAutoScores: overrideAuto = false,
  fibGrading = null,
  renderFooterActions,
  writingRecord,
  onClose,
}) => {
  const { t } = useTranslation();
  const auth = useContext(AuthContext);
  const { showConfirm, showAlert } = useDialog();
  // The grader can be popped out into its own window, so shortcuts listen there too.
  const windows = useAllWindows();
  useForgetOpenCriteriaOnUnmount();
  const whiteboardEnabled = auth
    ? canAccessQuizWhiteboardResponse(auth)
    : false;
  const [railCollapsedPref, setRailCollapsedPref] = useState(readRailCollapsed);
  const railCollapsed = railCollapsedPref;
  const [scoreCollapsed, setScoreCollapsed] = useState(readScoreCollapsed);
  const toggleScore = () => {
    const next = !scoreCollapsed;
    setScoreCollapsed(next);
    writeScoreCollapsed(next);
  };
  const [paneWidths, setPaneWidths] = useState(readPaneWidths);
  const paneWidthsRef = useRef(paneWidths);
  useLayoutEffect(() => {
    paneWidthsRef.current = paneWidths;
  }, [paneWidths]);
  const paneDragRef = useRef<{
    pane: keyof PaneWidths;
    startX: number;
    startWidth: number;
    maxWidth: number;
  } | null>(null);
  const resizePane = (pane: keyof PaneWidths, width: number, max: number) => {
    const next = Math.round(Math.min(Math.max(width, MIN_PANE_PX), max));
    setPaneWidths((prev) => ({ ...prev, [pane]: next }));
  };
  const startPaneDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    pane: keyof PaneWidths
  ) => {
    const handle = e.currentTarget;
    const paneEl =
      pane === 'list'
        ? handle.previousElementSibling
        : handle.nextElementSibling;
    const grid = handle.parentElement;
    if (!paneEl || !grid) return;
    handle.setPointerCapture(e.pointerId);
    paneDragRef.current = {
      pane,
      startX: e.clientX,
      startWidth: paneEl.getBoundingClientRect().width,
      maxWidth: grid.getBoundingClientRect().width * paneMaxFraction(pane),
    };
  };
  const movePaneDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = paneDragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    resizePane(
      drag.pane,
      drag.pane === 'list' ? drag.startWidth + dx : drag.startWidth - dx,
      drag.maxWidth
    );
  };
  const endPaneDrag = () => {
    if (!paneDragRef.current) return;
    paneDragRef.current = null;
    writePaneWidths(paneWidthsRef.current);
  };
  const paneKeyDown = (
    e: React.KeyboardEvent<HTMLDivElement>,
    pane: keyof PaneWidths
  ) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget;
    const paneEl =
      pane === 'list'
        ? handle.previousElementSibling
        : handle.nextElementSibling;
    const grid = handle.parentElement;
    if (!paneEl || !grid) return;
    const grow = (e.key === 'ArrowRight') === (pane === 'list');
    const next = Math.round(
      Math.min(
        Math.max(
          paneEl.getBoundingClientRect().width +
            (grow ? PANE_KEY_STEP_PX : -PANE_KEY_STEP_PX),
          MIN_PANE_PX
        ),
        grid.getBoundingClientRect().width * paneMaxFraction(pane)
      )
    );
    const updated = { ...paneWidthsRef.current, [pane]: next };
    setPaneWidths(updated);
    writePaneWidths(updated);
  };
  const resetPane = (pane: keyof PaneWidths) => {
    const updated = { ...paneWidthsRef.current, [pane]: null };
    setPaneWidths(updated);
    writePaneWidths(updated);
  };
  const toggleRail = () => {
    const next = !railCollapsedPref;
    setRailCollapsedPref(next);
    writeRailCollapsed(next);
  };
  const tg = useCallback(
    (key: string, params?: Record<string, unknown>) =>
      t(`quizMediaResponse.grading.${key}`, params),
    [t]
  );
  const scoreCollapseButton = (
    <IconButton
      icon={<PanelRightClose aria-hidden className="h-4 w-4" />}
      label={tg('collapseScore')}
      variant="muted"
      size="xs"
      shape="tight"
      onClick={toggleScore}
      {...tourTypeAttr('quiz-grading.score-collapse', 'quiz')}
      aria-expanded
    />
  );

  const showClassFilter = !!onClassFilterChange && classOptions.length > 1;
  // A class whose last response is gone falls back to every class.
  const activeClass =
    showClassFilter && classOptions.includes(classFilter) ? classFilter : 'all';
  const mediaEnabled = !!resolveTakeUrl;
  const questions = useMemo(
    () =>
      quiz.questions.filter(
        (q) =>
          (isFreeResponseType(q.type) ||
            (q.type === 'FIB' &&
              liveResponses.some((r) =>
                r.answers.some(
                  (a) => a.questionId === q.id && isPaperFibOwed(a)
                )
              )) ||
            (overrideAuto && !q.recording)) &&
          (mediaEnabled || !q.recording) &&
          (q.recording?.mode !== 'whiteboard' || whiteboardEnabled)
      ),
    [
      quiz.questions,
      liveResponses,
      mediaEnabled,
      whiteboardEnabled,
      overrideAuto,
    ]
  );

  const [pickedAttempts, setPickedAttempts] = useState<
    ReadonlyMap<string, number>
  >(() =>
    initialTarget?.attempt !== undefined
      ? new Map([[initialTarget.responseKey, initialTarget.attempt]])
      : new Map()
  );
  // Each retaking student is shown on one attempt: the picked one, else the latest with something to grade.
  const { allResponses, attemptsOf } = useMemo(() => {
    const byKey = new Map<
      string,
      { shown: GradableAttempt; options: GradableAttempt[] }
    >();
    if (!attemptsByResponseKey || attemptNumber !== undefined) {
      return { allResponses: liveResponses, attemptsOf: byKey };
    }
    const withWork = (r: QuizResponse) =>
      questions.some((q) =>
        buildQueue(q, [r], undefined, overrideAuto).some((row) =>
          row.targets.some((x) => !x.blank)
        )
      );
    const shownResponses = liveResponses.map((live) => {
      const key = responseKeyOf(live);
      const list = key ? attemptsByResponseKey.get(key) : undefined;
      if (!key || !list || list.length < 2) return live;
      const earlier = list.slice(0, -1);
      const lastEarlierN = earlier.reduce(
        (top, r) => Math.max(top, r.completedAttempts ?? 0),
        0
      );
      const done = live.completedAttempts ?? 0;
      const liveN = Math.max(
        live.status === 'completed' ? Math.max(done, 1) : done + 1,
        lastEarlierN + 1
      );
      const entries = [
        ...earlier.map((r, i) => ({
          response: r,
          option: {
            n: r.completedAttempts ?? i + 1,
            earlier: true,
            hasWork: withWork(r),
          },
        })),
        {
          response: live,
          option: { n: liveN, earlier: false, hasWork: withWork(live) },
        },
      ];
      const picked = pickedAttempts.get(key);
      const chosen =
        entries.find((e) => e.option.n === picked) ??
        [...entries].reverse().find((e) => e.option.hasWork) ??
        entries[entries.length - 1];
      byKey.set(key, {
        shown: chosen.option,
        options: entries.map((e) => e.option),
      });
      return chosen.response;
    });
    return { allResponses: shownResponses, attemptsOf: byKey };
  }, [
    attemptsByResponseKey,
    attemptNumber,
    liveResponses,
    questions,
    overrideAuto,
    pickedAttempts,
  ]);

  // The rail and Next both walk students in name order (callers pass "Last, First").
  const responses = useMemo(() => {
    const inClass =
      activeClass !== 'all'
        ? allResponses.filter((r) => r.classPeriod === activeClass)
        : allResponses;
    const nameOf = (r: QuizResponse) => {
      const key = responseKeyOf(r);
      return (key && displayNameByResponseKey?.get(key)) ?? '';
    };
    return [...inClass].sort((a, b) =>
      RAIL_NAME_COLLATOR.compare(nameOf(a), nameOf(b))
    );
  }, [allResponses, activeClass, displayNameByResponseKey]);

  // Option counts match the rail: students with something to grade, per class.
  const classCounts = useMemo(() => {
    const counts = new Map<string, number>();
    if (!showClassFilter) return counts;
    const gradable = new Set<QuizResponse>();
    for (const q of questions) {
      for (const row of buildQueue(q, allResponses, undefined, overrideAuto))
        gradable.add(row.response);
    }
    counts.set('all', gradable.size);
    for (const r of gradable) {
      if (r.classPeriod)
        counts.set(r.classPeriod, (counts.get(r.classPeriod) ?? 0) + 1);
    }
    return counts;
  }, [showClassFilter, questions, allResponses, overrideAuto]);

  const [mode, setMode] = useState<GraderMode>(graderMode);
  const [autoAdvanceOn, setAutoAdvanceOn] = useState(autoAdvance);
  const [initial] = useState(() =>
    initialIndexes(
      questions,
      responses,
      graderMode,
      initialTarget,
      overrideAuto
    )
  );
  const [questionIdx, setQuestionIdx] = useState(initial.questionIdx);
  const [studentIdx, setStudentIdx] = useState(initial.studentIdx);
  const [slotName, setSlotName] = useState<ArtifactSlot>('primary');
  const [clearing, setClearing] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [advanceArmed, setAdvanceArmed] = useState(false);
  const [allGradedUntil, setAllGradedUntil] = useState(0);

  if (questionIdx >= questions.length && questions.length > 0) {
    setQuestionIdx(0);
  }
  const question = questions[questionIdx];

  const extraSections = countedChoicesProp?.sections;
  const queuesByQuestion = useMemo(
    () =>
      questions.map((q) =>
        buildQueue(q, responses, extraSections, overrideAuto)
      ),
    [questions, responses, extraSections, overrideAuto]
  );
  const queue = queuesByQuestion[questionIdx] ?? [];
  // An unanswered question must not trap the teacher in the modal-level empty state.
  const hasAnyQueue = queuesByQuestion.some((rows) => rows.length > 0);

  const traversalQuestions = useMemo<TraversalQuestion[]>(
    () =>
      queuesByQuestion.map((rows, qi) => ({
        questionId: questions[qi].id,
        rows: rows.map((row) => ({
          studentKey: row.responseKey ?? '',
          slots: row.targets.map((x) => ({
            slot: targetSlot(x),
            // Nothing is owed on an answer that doesn't count.
            isGraded: !!row.notCounted || targetIsGraded(questions[qi], x),
          })),
        })),
      })),
    [queuesByQuestion, questions]
  );
  const traversal = useMemo(
    () => buildTraversal(mode, traversalQuestions),
    [mode, traversalQuestions]
  );
  // Every student with anything to grade, in first-seen order.
  const allStudents = useMemo(() => {
    const byKey = new Map<string, QueueRow>();
    for (const rows of queuesByQuestion) {
      for (const row of rows) {
        const key = row.responseKey ?? '';
        if (!byKey.has(key)) byKey.set(key, row);
      }
    }
    return collectStudents(traversalQuestions)
      .map((key) => byKey.get(key))
      .filter((row): row is QueueRow => !!row)
      .map((row) => ({ response: row.response, responseKey: row.responseKey }));
  }, [queuesByQuestion, traversalQuestions]);

  // The left rail lists this question's students, or every student.
  const students: {
    response: QuizResponse;
    responseKey: string | undefined;
  }[] = mode === 'question' ? queue : allStudents;
  // Rows shift when earlier attempts load or a student retakes; stay on the same student.
  const railKeys = students.map((s) => s.responseKey ?? '');
  const railSig = railKeys.join('\n');
  const [rail, setRail] = useState(() => ({
    sig: railSig,
    keys: railKeys,
    questionIdx,
    studentIdx,
    mode,
    pending:
      initialTarget &&
      railKeys[studentIdx] !== initialTarget.responseKey &&
      questions[questionIdx]?.id === initialTarget.questionId
        ? initialTarget.responseKey
        : undefined,
  }));
  // After an attempt switch, stay on that student; jump to a question their attempt answered if this one has none.
  const [followKey, setFollowKey] = useState<string | null>(null);
  if (rail.sig !== railSig) {
    // An attempt switch re-anchors itself below.
    const sameView =
      followKey === null &&
      rail.questionIdx === questionIdx &&
      rail.mode === mode;
    const untouched = sameView && rail.studentIdx === studentIdx;
    const want = untouched
      ? (rail.pending ?? rail.keys[studentIdx])
      : sameView
        ? rail.keys[studentIdx]
        : undefined;
    const idx = want === undefined ? -1 : railKeys.indexOf(want);
    const next = idx >= 0 ? idx : studentIdx;
    setRail({
      sig: railSig,
      keys: railKeys,
      questionIdx,
      studentIdx: next,
      mode,
      pending: untouched && idx < 0 ? rail.pending : undefined,
    });
    if (next !== studentIdx) setStudentIdx(next);
  }
  if (followKey !== null) {
    setFollowKey(null);
    const idx = students.findIndex((s) => s.responseKey === followKey);
    if (idx >= 0) {
      if (idx !== studentIdx) setStudentIdx(idx);
    } else {
      const qi = queuesByQuestion.findIndex((rows) =>
        rows.some((r) => r.responseKey === followKey)
      );
      if (qi >= 0) {
        setQuestionIdx(qi);
        if (mode === 'question') {
          setStudentIdx(
            queuesByQuestion[qi].findIndex((r) => r.responseKey === followKey)
          );
        }
      }
    }
  } else if (studentIdx >= students.length && students.length > 0) {
    setStudentIdx(0);
  }
  const student = students[studentIdx];
  const row: QueueRow | undefined =
    mode === 'question'
      ? queue[studentIdx]
      : queue.find((r) => r.responseKey === student?.responseKey);
  const response = row?.response ?? student?.response;
  const responseKey = row?.responseKey ?? student?.responseKey;
  const attemptInfo = useMemo(
    () => (responseKey ? attemptsOf.get(responseKey) : undefined),
    [attemptsOf, responseKey]
  );
  // Grades on an earlier attempt go to its saved copy.
  const writeAttempt = attemptInfo?.shown.earlier
    ? attemptInfo.shown.n
    : undefined;
  const earlierAttempt = attemptNumber ?? writeAttempt;
  // Paper tools and counted answers edit the live attempt only.
  const onLive = earlierAttempt === undefined;
  const paperPrivate = onLive ? paperPrivateProp : undefined;
  const resolvePaperCrop = onLive ? resolvePaperCropProp : undefined;
  const paperActions = onLive ? paperActionsProp : undefined;
  const countedChoices = onLive ? countedChoicesProp : undefined;
  const targets = row?.targets ?? [];
  const target: GradeTarget | undefined =
    targets.find((x) => x.kind === 'media' && x.slot.slot === slotName) ??
    targets[0];
  const slot = target?.kind === 'media' ? target.slot : undefined;
  const textEntry = target?.kind === 'text' ? target.entry : undefined;
  // Signals are keyed by completed attempts before the one graded; a submit has already bumped the count.
  const signalsAttempt =
    earlierAttempt !== undefined
      ? earlierAttempt - 1
      : Math.max(
          0,
          (response?.completedAttempts ?? 0) -
            (response?.status === 'completed' ? 1 : 0)
        );
  const writingPlayback = useAnswerWritingLog(
    response?.inputSignals,
    signalsAttempt,
    textEntry ? question?.id : undefined
  );
  const [playbackOpenKey, setPlaybackOpenKey] = useState<string | null>(null);
  const [showQuotes, setShowQuotes] = useState(false);
  const savedGrade = target ? targetGrade(target) : undefined;
  const autoTarget =
    overrideAuto &&
    !!question &&
    !!target &&
    isOverrideTarget(question, target);
  // The computed score, shown beside an override (D6).
  const autoPoints =
    autoTarget && question && textEntry && response
      ? gradeQuestionForResponse(
          question,
          textEntry.answer,
          { ...response, grading: undefined },
          fibGrading
        ).pointsEarned
      : null;
  const position = findPosition(
    traversal,
    questionIdx,
    responseKey,
    target ? targetSlot(target) : slotName
  );

  const nameFor = useCallback(
    (r: QuizResponse) => {
      const key = responseKeyOf(r);
      const fromMap = key ? displayNameByResponseKey?.get(key) : undefined;
      if (fromMap) return fromMap;
      if (r.pin) return `PIN ${r.pin}`;
      return r.studentUid?.slice(0, 8) ?? tg('student');
    },
    [displayNameByResponseKey, tg]
  );
  const studentLabel = response ? nameFor(response) : '';

  const maxPoints = question?.points ?? 1;

  const resolvedRubric = useMemo(
    () =>
      question
        ? resolveRubricForResponse(
            question,
            response?.studentUid,
            overridesBySourcedId,
            targetRefKeyByStudentUid,
            response?.modificationLevel
          )
        : { rubric: undefined, isOverridden: false, overrideMode: null },
    [
      question,
      response?.studentUid,
      response?.modificationLevel,
      overridesBySourcedId,
      targetRefKeyByStudentUid,
    ]
  );
  const effectiveRubric = resolvedRubric.rubric;
  const [attachingRubric, setAttachingRubric] = useState(false);
  const canAttachRubric =
    !!onAttachRubric &&
    !!question &&
    isFreeResponseType(question.type) &&
    !question.rubricSnapshot &&
    resolvedRubric.overrideMode === null &&
    Number.isInteger(maxPoints) &&
    maxPoints >= 1;
  const rubricCriteriaCount = effectiveRubric?.criteria.length ?? 0;

  const [pointsInput, setPointsInput] = useState('');
  const [comment, setComment] = useState('');
  const [draftAnnotations, setDraftAnnotations] = useState<
    WrittenAnswerAnnotation[]
  >([]);
  const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(
    null
  );
  const [draftRubricScores, setDraftRubricScores] = useState<
    WrittenAnswerRubricScore[]
  >([]);
  // Bumped by Clear override so the rubric panel remounts on the paper levels.
  const [rubricReset, setRubricReset] = useState(0);
  const [pinnedTakeIndex, setPinnedTakeIndex] = useState<number | null>(null);
  const [adjudication, setAdjudication] = useState<Adjudication>('none');
  const [hydrationKey, setHydrationKey] = useState('');
  const [draftMarkup, setDraftMarkup] = useState<PaperMarkupItem[]>([]);
  const [markupHydrationKey, setMarkupHydrationKey] = useState('');
  // Answers whose marks the teacher confirmed against the newer scan, by markup key.
  const [markupReviewed, setMarkupReviewed] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  // Marks the teacher cleared, so undo restores them with the scan they were drawn on.
  const [clearedMarkup, setClearedMarkup] = useState<{
    key: string;
    markup: PaperImageMarkup;
  } | null>(null);
  // Marks on answers with no score yet, kept while the grader is open so moving on never drops them.
  const [unsavedMarkup, setUnsavedMarkup] = useState<
    ReadonlyMap<string, UnsavedMarkup>
  >(() => new Map());
  const unsavedRef = useRef<ReadonlyMap<string, UnsavedMarkup>>(new Map());
  const editUnsaved = useCallback(
    (edit: (m: Map<string, UnsavedMarkup>) => void) => {
      const next = new Map(unsavedRef.current);
      edit(next);
      unsavedRef.current = next;
      setUnsavedMarkup(next);
    },
    []
  );
  // The last rubric total we auto-filled, so a manual override is recognizable.
  const lastAutoFilledPointsRef = useRef('');
  const pointsInputRef = useRef('');
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  pointsInputRef.current = pointsInput;
  const editSourceRef = useRef<EditSource>('none');
  // Auto-advance arms once per visit, and never for a grade that arrived complete.
  const wasCompleteOnEnterRef = useRef(false);
  const completeSeenRef = useRef(false);
  const lastWrittenRef = useRef(new Map<string, string>());

  // Strand tagging follows wherever the rubric is actually being scored —
  // the addendum slot grades against points alone, so it gets no chips.
  const taggableRubric =
    slot?.slot === 'addendum' ? undefined : effectiveRubric;

  // Where the last "N highlights" jump left off, so a second click walks to
  // the next passage for that strand rather than re-opening the first.
  const lastJumpRef = useRef<{ criterionId: string; index: number } | null>(
    null
  );
  // Bumped on each jump so the audio view seeks only when the grader asks,
  // not whenever a note takes focus.
  const [seek, setSeek] = useState({ ms: 0, nonce: 0 });

  const isUnavailable = !!slot?.captureUnavailable;

  const activeTake = useMemo(() => {
    if (!slot) return undefined;
    if (pinnedTakeIndex != null) {
      const hit = slot.takes.find((x) => x.takeIndex === pinnedTakeIndex);
      if (hit) return hit;
    }
    return selectGradedTake(slot);
  }, [slot, pinnedTakeIndex]);

  const draftCtx: GradeDraftContext | null = target
    ? {
        kind: target.kind,
        captureUnavailable: isUnavailable,
        maxPoints,
        rubricCriteriaCount: scoreless ? 0 : rubricCriteriaCount,
        rubric: scoreless ? undefined : effectiveRubric,
        teacherUid,
        answerText: textEntry?.answer ?? '',
        existingSnapshot: savedGrade?.gradingSnapshot,
        gradedTakeIndex: activeTake?.takeIndex,
        ...(scoreless ? { scoreless: true } : {}),
        ...(autoTarget ? { override: true } : {}),
        ...(savedGrade?.paperScore
          ? {
              paperScore: {
                scanId: savedGrade.paperScore.scanId,
                score: savedGrade.paperScore.score,
              },
            }
          : {}),
        ...(savedGrade?.paperRubric
          ? { paperRubric: savedGrade.paperRubric }
          : {}),
      }
    : null;

  const writeKey = attemptWriteKey(responseKey ?? '', writeAttempt);
  const targetKey = `${writeKey}::${target?.key ?? ''}`;
  const recordView =
    writingRecord && responseKey
      ? writingRecord.render({ responseKey, questionId: question?.id })
      : null;
  const hasReplay = !!writingPlayback || recordView != null;
  const showPlayback = hasReplay && playbackOpenKey === targetKey;
  const isPaperAnswer = !!textEntry && isPaperWrittenAnswer(textEntry);
  // A landed transcript or newer bubbled score rewrites the grade server-side; rehydrate so stale values never save back.
  const hydrateKey = isPaperAnswer
    ? `${targetKey}::${textEntry?.paperScanId ?? ''}::${textEntry?.paperTranscript ?? ''}::${textEntry?.answer ?? ''}::${savedGrade?.paperScore?.scanId ?? ''}::${savedGrade?.paperRubric?.scanId ?? ''}`
    : targetKey;
  if (hydrateKey !== hydrationKey) {
    setHydrationKey(hydrateKey);
    const hydrated = draftFromGrade(savedGrade);
    setPointsInput(hydrated.pointsInput);
    setComment(hydrated.comment);
    setDraftAnnotations(hydrated.annotations);
    setDraftRubricScores(hydrated.rubricScores);
    setRubricReset(0);
    setActiveAnnotationId(null);
    setSeek({ ms: 0, nonce: 0 });
    // eslint-disable-next-line react-hooks/refs -- reset alongside the hydrate state adjust
    lastJumpRef.current = null;
    setPinnedTakeIndex(hydrated.pinnedTakeIndex);
    setAdjudication(hydrated.adjudication);
    setSaveError(null);
    setAdvanceArmed(false);
    // eslint-disable-next-line react-hooks/refs -- reset alongside the hydrate state adjust
    editSourceRef.current = 'none';
    // eslint-disable-next-line react-hooks/refs -- reset alongside the hydrate state adjust
    completeSeenRef.current = false;
    // eslint-disable-next-line react-hooks/refs -- reset alongside the hydrate state adjust
    wasCompleteOnEnterRef.current = draftCtx
      ? isGradeComplete(hydrated, draftCtx)
      : false;
    // eslint-disable-next-line react-hooks/refs -- reset alongside the hydrate state adjust
    lastAutoFilledPointsRef.current =
      effectiveRubric &&
      rubricCriteriaCount > 0 &&
      savedGrade?.rubricScores?.length === rubricCriteriaCount
        ? String(
            clampPoints(
              rubricScoresToScore(effectiveRubric, savedGrade.rubricScores),
              maxPoints
            )
          )
        : '';
  }

  // Markup belongs to the scan, not the transcript, so a landed transcript never drops unsaved marks.
  const markupKey = `${targetKey}::${textEntry?.paperScanId ?? ''}`;
  if (markupKey !== markupHydrationKey) {
    setMarkupHydrationKey(markupKey);
    setDraftMarkup(
      unsavedMarkup.get(markupKey)?.items ??
        savedGrade?.imageMarkup?.items ??
        []
    );
  }
  const markupOn = !!auth?.canAccessFeature('paper-image-markup');
  const paperSeat = isPaperAnswer && response ? paperSeatOf(response) : null;
  const loadBatch = useCallback<PaperBatchLoader>(
    (batchId) =>
      loadPaperBatch
        ? loadPaperBatch(batchId)
        : getPaperBatch(teacherUid, batchId),
    [loadPaperBatch, teacherUid]
  );
  const answerBox = usePaperAnswerBox({
    enabled:
      markupOn &&
      isPaperAnswer &&
      !!resolvePaperCrop &&
      !!textEntry &&
      !!handwritingArtifact(textEntry),
    batchId: paperSeat?.batchId,
    seat: paperSeat?.seat,
    questionId: question?.id ?? '',
    load: loadBatch,
  });
  const keptPageLoader = useKeptPageLoader(
    loadKeptPage,
    'FreeResponseGrader.loadKeptPage'
  );
  const paperScan = usePaperQuestionScan({
    enabled: !isPaperAnswer,
    quiz,
    response,
    responseKey,
    questionId: question?.id,
    sessionId,
    loadBatch,
    loadPage: keptPageLoader,
  });
  const setBubble = paperActions?.setBubble;
  const bubbleEdit = paperScan.status === 'ready' ? paperScan.bubbles : null;
  const bubbleAnswer = response?.answers.find(
    (a) => a.questionId === question?.id
  )?.answer;
  const paperBubbleFix =
    bubbleEdit && setBubble && sessionId && responseKey && question ? (
      <PaperBubbleFix
        key={`${responseKey}|${question.id}`}
        edit={bubbleEdit}
        answer={typeof bubbleAnswer === 'string' ? bubbleAnswer : ''}
        fieldKey={question.id}
        onSave={(answer) =>
          setBubble({ sessionId, responseKey, questionId: question.id, answer })
        }
      />
    ) : null;
  const markupEditable = answerBox.status === 'ready';
  const scanNow = textEntry?.paperScanId;
  const editedMarkup = imageMarkupForSave({
    editable: markupEditable,
    saved: savedGrade?.imageMarkup,
    items: draftMarkup,
    scanId: scanNow,
    page: answerBox.status === 'ready' ? answerBox.box.page : undefined,
    restorable:
      clearedMarkup?.key === markupKey ? clearedMarkup.markup : undefined,
  });
  // Untouched marks keep their old scan; confirming them records the scan they were checked against.
  const imageMarkup =
    editedMarkup &&
    scanNow &&
    markupReviewed.has(markupKey) &&
    editedMarkup === savedGrade?.imageMarkup &&
    editedMarkup.scanId !== scanNow
      ? { ...editedMarkup, reviewedForScanId: scanNow }
      : editedMarkup;
  const markupDirty =
    markupEditable &&
    (!markupItemsEqual(draftMarkup, savedGrade?.imageMarkup?.items) ||
      imageMarkup?.reviewedForScanId !==
        savedGrade?.imageMarkup?.reviewedForScanId);
  const earlierScan =
    markupEditable &&
    !!imageMarkup &&
    !!scanNow &&
    imageMarkup.scanId !== scanNow &&
    imageMarkup.reviewedForScanId !== scanNow;
  const handleLooksRight = () => {
    editSourceRef.current = 'markup';
    setMarkupReviewed((prev) => new Set(prev).add(markupKey));
  };
  const bankForPaper = useContext(CommentBankContext);
  const legacySavedComments = useSavedMarkupComments(
    auth,
    markupOn && !bankForPaper
  );
  const bankSavedComments = useBankMarkupComments(bankForPaper, markupOn);
  const savedComments = bankForPaper ? bankSavedComments : legacySavedComments;
  const savedMarkupItems = savedGrade?.imageMarkup?.items;
  const markupQuestionId = question?.id ?? '';
  const handleMarkupChange = (next: PaperMarkupItem[]) => {
    editSourceRef.current = 'markup';
    if (next.length === 0 && imageMarkup) {
      setClearedMarkup({ key: markupKey, markup: imageMarkup });
    }
    setDraftMarkup(next);
    editUnsaved((m) => {
      if (markupItemsEqual(next, savedMarkupItems)) m.delete(markupKey);
      else
        m.set(markupKey, {
          responseKey: responseKey ?? '',
          questionId: markupQuestionId,
          items: next,
        });
    });
  };

  // The audio view remounts per take with a fresh handled-nonce, so a seek
  // from the previous take would replay on this one. Keyed on the take
  // rather than the Takes-list click, so every path that swaps one resets.
  const takeKey = `${targetKey}::${activeTake?.takeIndex ?? 0}`;
  const [seekTakeKey, setSeekTakeKey] = useState(takeKey);
  if (takeKey !== seekTakeKey) {
    setSeekTakeKey(takeKey);
    setSeek({ ms: 0, nonce: 0 });
    // eslint-disable-next-line react-hooks/refs -- reset alongside the take state adjust
    lastJumpRef.current = null;
  }

  const handleRubricScoresChange = useCallback(
    // eslint-disable-next-line react-hooks/preserve-manual-memoization -- deps kept as written
    (scores: WrittenAnswerRubricScore[], derivedPoints: number) => {
      editSourceRef.current = 'rubric';
      setDraftRubricScores(scores);
      if (rubricCriteriaCount === 0 || scores.length !== rubricCriteriaCount)
        return;
      const next = String(clampPoints(derivedPoints, maxPoints));
      const lastAutoFilled = lastAutoFilledPointsRef.current;
      if (next === lastAutoFilled) return;
      const current = pointsInputRef.current;
      if (current !== '' && current !== lastAutoFilled) return;
      lastAutoFilledPointsRef.current = next;
      setPointsInput(next);
    },
    [rubricCriteriaCount, maxPoints]
  );
  const handleAnnotationsChange = useCallback(
    (next: WrittenAnswerAnnotation[]) => {
      editSourceRef.current = 'annotations';
      setDraftAnnotations(next);
    },
    []
  );

  // How many highlights carry each strand, for the rubric panel's counts.
  const tagCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const a of draftAnnotations)
      for (const tag of a.rubricCriteria ?? [])
        counts[tag.criterionId] = (counts[tag.criterionId] ?? 0) + 1;
    return counts;
  }, [draftAnnotations]);
  const tagCommentCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const a of draftAnnotations) {
      if (!a.comment?.trim() && !a.bankComments?.length) continue;
      for (const tag of a.rubricCriteria ?? [])
        counts[tag.criterionId] = (counts[tag.criterionId] ?? 0) + 1;
    }
    return counts;
  }, [draftAnnotations]);

  // Walk that strand's tagged passages in text order, one per click. Opening
  // the annotation is what scrolls the mark (text) or seeks the take (audio).
  const handleJumpToTagged = useCallback(
    // eslint-disable-next-line react-hooks/preserve-manual-memoization -- deps kept as written
    (criterionId: string) => {
      const tagged = draftAnnotations
        .filter((a) =>
          a.rubricCriteria?.some((t) => t.criterionId === criterionId)
        )
        .sort((a, b) => a.from - b.from);
      if (tagged.length === 0) return;
      const last = lastJumpRef.current;
      const index =
        last?.criterionId === criterionId
          ? (last.index + 1) % tagged.length
          : 0;
      lastJumpRef.current = { criterionId, index };
      const target = tagged[index];
      setActiveAnnotationId(target.id);
      setSeek((prev) => ({ ms: target.from, nonce: prev.nonce + 1 }));
    },
    [draftAnnotations]
  );

  // Highlights per Comment bank item, in first-use order, for the counts row (G6).
  const bankCounts = useMemo(() => {
    const counts = new Map<
      string,
      {
        tag: NonNullable<WrittenAnswerAnnotation['bankComments']>[number];
        count: number;
      }
    >();
    for (const a of draftAnnotations)
      for (const tag of a.bankComments ?? []) {
        const row = counts.get(tag.itemId);
        if (row) row.count += 1;
        else counts.set(tag.itemId, { tag, count: 1 });
      }
    return [...counts.values()];
  }, [draftAnnotations]);
  const lastBankJumpRef = useRef<{ itemId: string; index: number } | null>(
    null
  );
  const handleJumpToBankItem = useCallback(
    // eslint-disable-next-line react-hooks/preserve-manual-memoization -- same walk as handleJumpToTagged
    (itemId: string) => {
      const tagged = draftAnnotations
        .filter((a) => a.bankComments?.some((t) => t.itemId === itemId))
        .sort((a, b) => a.from - b.from);
      if (tagged.length === 0) return;
      const last = lastBankJumpRef.current;
      const index =
        last?.itemId === itemId ? (last.index + 1) % tagged.length : 0;
      lastBankJumpRef.current = { itemId, index };
      const target = tagged[index];
      setActiveAnnotationId(target.id);
      setSeek((prev) => ({ ms: target.from, nonce: prev.nonce + 1 }));
    },
    [draftAnnotations]
  );
  const commentBank = useContext(CommentBankContext);
  const commentRef = useRef<HTMLTextAreaElement | null>(null);

  // Playback: resolve the archived take's bytes from the teacher's own Drive.
  const [takeUrl, setTakeUrl] = useState<string | null>(null);
  const [loadingTake, setLoadingTake] = useState(false);
  const [takeError, setTakeError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  // A whiteboard take loads its own three files.
  const driveFileId =
    activeTake?.playable && !activeTake.whiteboard
      ? activeTake.archive?.driveFileId
      : undefined;
  const resolverRef = useRef(resolveTakeUrl);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  resolverRef.current = resolveTakeUrl;

  useEffect(() => {
    const resolver = resolverRef.current;
    if (!driveFileId || !resolver) {
      setTakeUrl(null);
      setTakeError(null);
      setLoadingTake(false);
      return;
    }
    let cancelled = false;
    let created: string | null = null;
    setLoadingTake(true);
    setTakeError(null);
    resolver(driveFileId)
      .then((url) => {
        created = url;
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        setTakeUrl(url);
      })
      .catch(() => {
        if (!cancelled) setTakeError(tg('player.loadFailed'));
      })
      .finally(() => {
        if (!cancelled) setLoadingTake(false);
      });
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
      setTakeUrl(null);
    };
  }, [driveFileId, reloadNonce, tg]);

  const draft: GradeDraft = {
    pointsInput,
    comment,
    annotations: draftAnnotations,
    rubricScores: draftRubricScores,
    pinnedTakeIndex,
    adjudication,
  };
  const savedPointsStr = savedGrade ? String(savedGrade.pointsAwarded) : '';
  const savedComment = savedGrade?.overallComment ?? '';
  const isDirty = isUnavailable
    ? adjudication !== adjudicationOf(savedGrade) ||
      comment !== savedComment ||
      pointsInput !== savedPointsStr
    : pointsInput !== savedPointsStr ||
      comment !== savedComment ||
      (pinnedTakeIndex ?? null) !== (savedGrade?.gradedTakeIndex ?? null) ||
      !annotationListsEqual(draftAnnotations, savedGrade?.annotations) ||
      !rubricScoreListsEqual(draftRubricScores, savedGrade?.rubricScores) ||
      markupDirty;
  const paperScore = savedGrade?.paperScore;
  // On a rubric question the bubbled levels are the paper grade; an older bubbled score is ignored.
  const paperRubric = isUnavailable
    ? undefined
    : resolvePaperRubric(effectiveRubric, savedGrade?.paperRubric);
  const paperOverridden = paperRubric
    ? !rubricMatchesPaper(draftRubricScores, paperRubric)
    : !!paperScore && parsePoints(pointsInput, maxPoints) !== paperScore.score;
  const complete = draftCtx ? isGradeComplete(draft, draftCtx) : false;
  const pointsOutOfRange =
    pointsInput.trim() !== '' && parsePoints(pointsInput, maxPoints) === null;
  const substituteNoteMissing =
    isUnavailable && adjudication === 'substitute' && !comment.trim();

  // Latest-value mirrors so flushes triggered by navigation see the current draft.
  const writeInfoRef = useRef({
    draft,
    ctx: draftCtx,
    targetKey,
    responseKey,
    writeKey,
    key: target?.key,
    studentLabel,
    isDirty,
    imageMarkup,
    markupKey,
  });
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  writeInfoRef.current = {
    draft,
    ctx: draftCtx,
    targetKey,
    responseKey,
    writeKey,
    key: target?.key,
    studentLabel,
    isDirty,
    imageMarkup,
    markupKey,
  };

  const writeToAttempt = useCallback(
    (key: string, gradeKey: string, grade: WrittenAnswerGrade) => {
      const { responseKey: rk, attempt } = parseAttemptWriteKey(key);
      return attempt === undefined
        ? onSaveGrade(rk, gradeKey, grade)
        : onSaveGrade(rk, gradeKey, grade, attempt);
    },
    [onSaveGrade]
  );
  const writeQueue = useGradeWriteQueue(writeToAttempt);
  const { enqueue, flushAll, failed: failedWrites } = writeQueue;

  const commitDraft = useCallback(
    (silent: boolean): boolean => {
      const info = writeInfoRef.current;
      if (!info.ctx || !info.key) return false;
      if (!info.responseKey) {
        if (!silent) setSaveError(tg('errors.noIdentifier'));
        return false;
      }
      const built = buildGradeFromDraft(info.draft, info.ctx);
      if (!built.ok) {
        if (!silent) setSaveError(tg(`errors.${built.error}`));
        return false;
      }
      const grade =
        info.ctx.kind === 'text' && info.imageMarkup
          ? { ...built.grade, imageMarkup: info.imageMarkup }
          : built.grade;
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { gradedAt, ...stable } = grade;
      const signature = JSON.stringify(stable);
      if (lastWrittenRef.current.get(info.targetKey) === signature)
        return false;
      lastWrittenRef.current.set(info.targetKey, signature);
      setSaveError(null);
      enqueue(info.writeKey, info.key, grade, info.studentLabel);
      if (unsavedRef.current.has(info.markupKey))
        editUnsaved((m) => m.delete(info.markupKey));
      return true;
    },
    [enqueue, tg, editUnsaved]
  );

  const pendingWriteRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelPendingWrite = useCallback(() => {
    if (pendingWriteRef.current) {
      clearTimeout(pendingWriteRef.current);
      pendingWriteRef.current = null;
    }
  }, []);

  const arm = useCallback(() => {
    if (!autoAdvanceOn) return;
    setAdvanceArmed(true);
  }, [autoAdvanceOn]);

  // Complete grades save themselves; the source of the edit sets the pace.
  useEffect(() => {
    cancelPendingWrite();
    if (!draftCtx || !isDirty || !complete) return;
    const source = editSourceRef.current;
    if (source === 'none') return;
    const firstCompletion = !completeSeenRef.current;
    completeSeenRef.current = true;
    const mayArm = !wasCompleteOnEnterRef.current;
    const rubricActive = rubricCriteriaCount > 0 && !isUnavailable;

    if (source === 'rubric' && firstCompletion) {
      commitDraft(false);
      if (mayArm) arm();
      return;
    }
    if (
      source === 'adjudication' &&
      (adjudication === 'excuse' || adjudication === 'blank')
    ) {
      commitDraft(false);
      if (mayArm) arm();
      return;
    }
    if (source === 'points' && !rubricActive) {
      pendingWriteRef.current = setTimeout(() => {
        pendingWriteRef.current = null;
        commitDraft(false);
        if (mayArm) arm();
      }, POINTS_IDLE_MS);
      return;
    }
    pendingWriteRef.current = setTimeout(() => {
      pendingWriteRef.current = null;
      commitDraft(false);
    }, REEDIT_DEBOUNCE_MS);
    return cancelPendingWrite;
    // The draft fields are the trigger; everything else is read through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    pointsInput,
    comment,
    draftAnnotations,
    draftRubricScores,
    pinnedTakeIndex,
    adjudication,
    draftMarkup,
    markupReviewed,
  ]);

  // Banks whatever is on the form before the target changes.
  const leaveTarget = useCallback(() => {
    cancelPendingWrite();
    setAdvanceArmed(false);
    if (writeInfoRef.current.isDirty) commitDraft(true);
  }, [cancelPendingWrite, commitDraft]);

  const jumpTo = useCallback(
    (next: TraversalTarget) => {
      leaveTarget();
      setQuestionIdx(next.questionIdx);
      const list =
        mode === 'question' ? queuesByQuestion[next.questionIdx] : allStudents;
      const idx = list.findIndex((s) => s.responseKey === next.studentKey);
      setStudentIdx(Math.max(0, idx));
      setSlotName(next.slot);
    },
    [leaveTarget, mode, queuesByQuestion, allStudents]
  );

  // Moves to the next (or previous) target still owed a grade, wrapping.
  const advance = useCallback(
    (dir: 1 | -1) => {
      const next = nextUngraded(traversal, position, dir);
      if (next === null) {
        leaveTarget();
        setAllGradedUntil(Date.now() + ALL_GRADED_PILL_MS);
        return;
      }
      jumpTo(traversal[next]);
    },
    [traversal, position, leaveTarget, jumpTo]
  );

  useEffect(() => {
    if (!advanceArmed) return;
    const timer = setTimeout(() => advance(1), ADVANCE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [advanceArmed, advance]);

  useEffect(() => {
    if (allGradedUntil === 0) return;
    const timer = setTimeout(
      () => setAllGradedUntil(0),
      Math.max(0, allGradedUntil - Date.now())
    );
    return () => clearTimeout(timer);
  }, [allGradedUntil]);

  // Any further touch on the right rail means the teacher is not done here.
  const railRef = useRef<HTMLElement | null>(null);
  const advanceArmedRef = useRef(false);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  advanceArmedRef.current = advanceArmed;
  // Marking up the scan is more work on this answer, so it holds off auto-advance too.
  const holdAdvance = useCallback(() => {
    if (advanceArmedRef.current) setAdvanceArmed(false);
  }, []);
  useEffect(() => {
    const rail = railRef.current;
    if (!rail) return;
    const onTouch = () => {
      if (advanceArmedRef.current) setAdvanceArmed(false);
    };
    rail.addEventListener('pointerdown', onTouch, true);
    rail.addEventListener('keydown', onTouch, true);
    return () => {
      rail.removeEventListener('pointerdown', onTouch, true);
      rail.removeEventListener('keydown', onTouch, true);
    };
  });

  const goPrevQuestion = useCallback(() => {
    leaveTarget();
    setQuestionIdx((i) => Math.max(0, i - 1));
    if (mode === 'question') setStudentIdx(0);
  }, [leaveTarget, mode]);
  const goNextQuestion = useCallback(() => {
    leaveTarget();
    setQuestionIdx((i) => Math.min(Math.max(0, questions.length - 1), i + 1));
    if (mode === 'question') setStudentIdx(0);
  }, [leaveTarget, mode, questions.length]);
  const selectStudent = useCallback(
    (idx: number) => {
      leaveTarget();
      setStudentIdx(idx);
    },
    [leaveTarget]
  );
  const changeClassFilter = useCallback(
    (next: string) => {
      leaveTarget();
      setStudentIdx(0);
      onClassFilterChange?.(next);
    },
    [leaveTarget, onClassFilterChange]
  );
  const selectSlot = useCallback(
    (next: ArtifactSlot) => {
      leaveTarget();
      setSlotName(next);
    },
    [leaveTarget]
  );

  const changeMode = useCallback(
    (next: GraderMode) => {
      if (next === mode) return;
      leaveTarget();
      // Keep the same student in view across the switch.
      const key = writeInfoRef.current.responseKey;
      const list =
        next === 'question' ? queuesByQuestion[questionIdx] : allStudents;
      const idx = list.findIndex((s) => s.responseKey === key);
      setStudentIdx(Math.max(0, idx));
      setMode(next);
      onGraderModeChange?.(next);
    },
    [
      mode,
      leaveTarget,
      queuesByQuestion,
      questionIdx,
      allStudents,
      onGraderModeChange,
    ]
  );
  const toggleAutoAdvance = useCallback(() => {
    const next = !autoAdvanceOn;
    setAutoAdvanceOn(next);
    if (!next) setAdvanceArmed(false);
    onAutoAdvanceChange?.(next);
  }, [autoAdvanceOn, onAutoAdvanceChange]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (isTextEntryTarget(e.target)) return;
      if (e.key === 'ArrowLeft' || e.key === 'k') {
        e.preventDefault();
        advance(-1);
      } else if (e.key === 'ArrowRight' || e.key === 'j') {
        e.preventDefault();
        advance(1);
      }
    };
    for (const win of windows) win.addEventListener('keydown', handler);
    return () => {
      for (const win of windows) win.removeEventListener('keydown', handler);
    };
  }, [advance, windows]);

  const handlePointsKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      cancelPendingWrite();
      if (!complete) {
        commitDraft(false);
        return;
      }
      completeSeenRef.current = true;
      commitDraft(false);
      arm();
    },
    [cancelPendingWrite, complete, commitDraft, arm]
  );

  const handleUndoExcuse = useCallback(async () => {
    if (!onClearGrade || !target || !responseKey) return;
    setClearing(true);
    setSaveError(null);
    setAdvanceArmed(false);
    try {
      await (writeAttempt === undefined
        ? onClearGrade(responseKey, target.key)
        : onClearGrade(responseKey, target.key, writeAttempt));
      lastWrittenRef.current.delete(targetKey);
      setHydrationKey('');
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : tg('errors.undoFailed')
      );
    } finally {
      setClearing(false);
    }
  }, [onClearGrade, target, responseKey, writeAttempt, targetKey, tg]);

  const onCloseRef = useRef(onClose);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  onCloseRef.current = onClose;
  const handleClose = useCallback(() => {
    leaveTarget();
    const unscored = unsavedRef.current.size;
    const ask =
      unscored > 0
        ? showConfirm(tg('unsavedMarks.body', { count: unscored }), {
            title: tg('unsavedMarks.title'),
            confirmLabel: tg('unsavedMarks.closeAnyway'),
            cancelLabel: tg('unsavedMarks.goBack'),
            variant: 'warning',
          })
        : Promise.resolve(true);
    void ask.then((closeAnyway) => {
      if (!closeAnyway) return;
      void flushAll().then(async (failures) => {
        if (failures.length > 0) {
          const names = failures.map((f) => f.studentName).join(', ');
          if (
            !(await showConfirm(tg('closeWithFailures', { names }), {
              variant: 'warning',
            }))
          )
            return;
        }
        onCloseRef.current();
      });
    });
  }, [leaveTarget, flushAll, tg, showConfirm]);

  const flushForFooter = useCallback(async (): Promise<boolean> => {
    cancelPendingWrite();
    commitDraft(true);
    const failures = await flushAll();
    return failures.length === 0;
  }, [cancelPendingWrite, commitDraft, flushAll]);

  const handleExcuse = useCallback(() => {
    const info = writeInfoRef.current;
    if (!info.responseKey || !info.key) return;
    cancelPendingWrite();
    editSourceRef.current = 'none';
    setPointsInput('');
    enqueue(
      info.writeKey,
      info.key,
      {
        pointsAwarded: 0,
        excused: true,
        gradedBy: teacherUid,
        gradedAt: Date.now(),
      },
      info.studentLabel
    );
  }, [cancelPendingWrite, enqueue, teacherUid, setPointsInput]);

  const classFilterSelect = showClassFilter ? (
    <Select
      value={activeClass}
      onChange={(value) => changeClassFilter(value)}
      aria-label={tg('classFilter')}
      title={tg('classFilter')}
      anchor={tourTypeAttr('quiz-grading.class-filter', 'quiz')}
      size="xs"
    >
      {['all', ...classOptions].map((p) => (
        <option key={p} value={p}>
          {`${p === 'all' ? tg('allClasses') : p} (${classCounts.get(p) ?? 0})`}
        </option>
      ))}
    </Select>
  ) : null;

  if (questions.length === 0 || !hasAnyQueue || !question) {
    const noQuestions = questions.length === 0;
    return (
      <Modal
        isOpen
        onClose={handleClose}
        variant="bare"
        zIndex="z-modal"
        maxWidth="max-w-lg"
        ariaLabel={tg('title')}
        className="rounded-2xl bg-white shadow-2xl"
      >
        <div className="p-10 text-center text-slate-600">
          <Pencil aria-hidden className="mx-auto mb-3 h-8 w-8 text-slate-400" />
          <p className="text-lg font-bold">
            {tg(noQuestions ? 'emptyQuestions.title' : 'empty.title')}
          </p>
          <p className="mt-2 text-sm text-slate-500">
            {tg(noQuestions ? 'emptyQuestions.body' : 'empty.body')}
          </p>
          {!noQuestions && activeClass !== 'all' && classFilterSelect && (
            <div className="mx-auto mt-4 max-w-xs">{classFilterSelect}</div>
          )}
          <Button
            type="button"
            onClick={handleClose}
            {...tourTypeAttr('quiz-grading.empty-close', 'quiz')}
            variant="quiet"
            textCase="sentence"
            shape="xl"
            className="mt-6"
          >
            {tg('close')}
          </Button>
        </div>
      </Modal>
    );
  }

  const isMedia = target?.kind === 'media';
  const slotExcused = !!slot && isSlotExcused(slot);
  const paperDocFor = (key: string | undefined): PaperPrivateAnswer | null =>
    key ? (paperPrivate?.get(paperPrivateKey(key, question.id)) ?? null) : null;
  const privateDoc = isPaperAnswer ? paperDocFor(responseKey) : null;
  const paperCrop = textEntry ? handwritingArtifact(textEntry) : null;
  const handleClearPaperOverride = () => {
    if (paperRubric && effectiveRubric) {
      const scores = paperRubricScores(
        effectiveRubric,
        paperRubric,
        draftRubricScores
      );
      const total = String(
        clampPoints(rubricScoresToScore(effectiveRubric, scores), maxPoints)
      );
      editSourceRef.current = 'rubric';
      setDraftRubricScores(scores);
      setRubricReset((n) => n + 1);
      lastAutoFilledPointsRef.current = total;
      setPointsInput(total);
      return;
    }
    if (!paperScore) return;
    editSourceRef.current = 'points';
    setPointsInput(String(paperScore.score));
  };
  const headerVocabulary = row?.notCounted
    ? NOT_COUNTED_VOCABULARY
    : targetVocabulary(target, privateDoc?.status, autoTarget);
  // The over-answered section this answer belongs to, for the counted-answers menu.
  const extraSection =
    countedChoices && response && question
      ? countedChoiceSections(
          response,
          countedChoices.sections,
          quiz.questions
        ).find((o) => o.options.some((x) => x.questionId === question.id))
      : undefined;
  const saveCounted = async (sectionId: string, ids: string[] | null) => {
    if (!countedChoices || !responseKey) return;
    try {
      await countedChoices.onSave(responseKey, sectionId, ids);
    } catch (err) {
      void showAlert(err instanceof Error ? err.message : 'Could not save.');
    }
  };
  const paperBadge = (
    <StatusBadge tone="neutral" shape="tag" className="shrink-0">
      <FileScan aria-hidden className="h-3 w-3" />
      {tg('paper.badge')}
    </StatusBadge>
  );
  const unplayable =
    isMedia && !isUnavailable ? takeUnplayableReason(activeTake) : null;
  const studentAnswer = textEntry?.answer ?? '';
  // The stored answer is sanitized rich-text HTML; back-translation always
  // operates on the plain-text projection the annotation pipeline already uses.
  const studentAnswerPlainText = htmlToPlainText(studentAnswer);
  const answerWordCount = countWordsCached(studentAnswer);
  const outsideWordRange =
    !isMedia && wordLimitStatus(answerWordCount, question).tone !== 'ok';
  const tabSwitches = response?.tabSwitchWarnings ?? 0;
  const snapshotForList =
    savedGrade?.gradingSnapshot ??
    (studentAnswer ? sanitizeQuizResponse(studentAnswer) : '');
  const answerLocale = textEntry?.locale;
  const backTranslationResponseKey = response
    ? responseKeyOf(response)
    : undefined;
  // Back-translation grades prose, so only true free-response answers qualify.
  const showBackTranslation =
    !!onSaveBackTranslation &&
    !isMedia &&
    !!question &&
    isFreeResponseType(question.type) &&
    !!studentAnswer &&
    isBackTranslatableLocale(answerLocale);
  const showPoints =
    !scoreless && (!isUnavailable || adjudication === 'substitute');
  const mediaTargets = targets.filter((x) => x.kind === 'media');
  const showAllGraded = allGradedUntil > 0;

  // Spoken position only; the rail, the question stepper and the graded count show it on screen.
  const subtitle = (
    <span className="flex flex-wrap items-center gap-2">
      <span>
        {tg('questionOf', { index: questionIdx + 1, total: questions.length })}
      </span>
      {student && (
        <>
          <span className="text-slate-300">·</span>
          <span>
            {tg('studentOf', {
              index: studentIdx + 1,
              total: students.length,
            })}
          </span>
        </>
      )}
      {activeClass !== 'all' && (
        <>
          <span className="text-slate-300">·</span>
          <span>{activeClass}</span>
        </>
      )}
    </span>
  );

  // Graded shows beside the score and ungraded shows nothing; other states (excused, transcribing) stay here.
  const headerScored =
    headerVocabulary.key.endsWith('.scored') &&
    !slotExcused &&
    !!target &&
    showPoints;
  const responseRowShown =
    target?.kind === 'text' && (!!studentAnswer || !isPaperAnswer);
  const gradedChip = headerScored && (
    <StatusBadge
      tone="success"
      shape="tag"
      className="ml-auto shrink-0 self-center"
    >
      <CheckCircle2 aria-hidden className="h-3 w-3" />
      {t(headerVocabulary.key)}
    </StatusBadge>
  );
  const showStateChip =
    !headerScored && !headerVocabulary.key.endsWith('.awaiting-grade');
  const showTabChip = railCollapsed && tabSwitches > 0;
  const statusRowChip = !responseRowShown && gradedChip;
  const pickAttempt = (n: number) => {
    if (!responseKey || attemptInfo?.shown.n === n) return;
    leaveTarget();
    setPickedAttempts((prev) => new Map(prev).set(responseKey, n));
    setFollowKey(responseKey);
  };
  const attemptPicker = attemptInfo && attemptInfo.options.length > 1 && (
    <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
      <span>{tg('attemptLabel')}</span>
      <div
        role="group"
        aria-label={tg('attemptLabel')}
        className="flex items-center rounded-lg bg-slate-200/70 p-0.5"
      >
        {attemptInfo.options.map((o) => {
          const on = o.n === attemptInfo.shown.n;
          return (
            <button
              key={o.n}
              type="button"
              onClick={() => pickAttempt(o.n)}
              disabled={!o.hasWork && !on}
              aria-pressed={on}
              {...tourTypeAttr('quiz-grading.attempt', 'quiz')}
              className={`touch-target-expand relative rounded-md px-2.5 py-1 transition-colors ${
                on
                  ? 'bg-white text-brand-blue-dark shadow-sm'
                  : o.hasWork
                    ? 'text-slate-700 hover:text-slate-900'
                    : 'cursor-default text-slate-500'
              }`}
            >
              {o.hasWork ? o.n : tg('attemptNoAnswers', { n: o.n })}
            </button>
          );
        })}
      </div>
    </div>
  );

  const studentStatusRow = response &&
    (showStateChip ||
      isPaperAnswer ||
      showTabChip ||
      statusRowChip ||
      attemptPicker) && (
      <div className="flex flex-wrap items-center gap-2">
        {attemptPicker}
        {showStateChip && (
          <span
            className={`inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xxs uppercase tracking-wider ${headerVocabulary.chip}`}
          >
            {t(headerVocabulary.key)}
          </span>
        )}
        {isPaperAnswer && paperBadge}
        {showTabChip && (
          <StatusBadge
            tone="warn"
            shape="tag"
            title={tg('tabSwitchesTitle', { count: tabSwitches })}
          >
            <ShieldAlert aria-hidden className="h-3 w-3" />
            {tg('tabSwitches', { count: tabSwitches })}
          </StatusBadge>
        )}
        {statusRowChip}
      </div>
    );

  const status = writeQueue.status;
  const statusChip =
    status === 'saving' ? (
      <span
        role="status"
        className="inline-flex items-center gap-1 text-xs font-semibold text-white/80"
      >
        <Spinner size="xs" />
        {tg('status.saving')}
      </span>
    ) : status === 'saved' ? (
      <span
        role="status"
        className="inline-flex items-center gap-1 text-xs font-semibold text-white/80"
      >
        <Check aria-hidden className="h-3.5 w-3.5" />
        {tg('status.saved')}
      </span>
    ) : status === 'error' ? (
      <span role="status">
        <button
          type="button"
          onClick={writeQueue.retryAll}
          {...tourTypeAttr('quiz-grading.retry-save', 'quiz')}
          title={failedWrites.map((f) => f.studentName).join(', ')}
          className="inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-xs font-bold text-brand-red-dark transition-colors hover:bg-brand-red-lighter"
        >
          <AlertCircle aria-hidden className="h-3.5 w-3.5" />
          {tg('status.failed')}
          <span aria-hidden className="text-brand-red-primary/60">
            ·
          </span>
          {tg('status.retry')}
        </button>
      </span>
    ) : null;

  const modeToggle = (onAccent: boolean) => (
    <div
      role="group"
      aria-label={tg('mode.label')}
      className={`flex items-center rounded-lg p-0.5 text-xs font-bold ${
        onAccent ? 'bg-white/15' : 'bg-slate-200/70'
      }`}
    >
      {(['question', 'student'] as const).map((m) => (
        <button
          key={m}
          type="button"
          onClick={() => changeMode(m)}
          {...tourFieldAttr('quiz-grading.mode-toggle', 'quiz', m)}
          aria-pressed={mode === m}
          className={`flex-1 rounded-md px-1.5 py-1 transition-colors ${
            mode === m
              ? 'bg-white text-brand-blue-dark shadow-xs'
              : onAccent
                ? 'text-white/85 hover:bg-white/10 hover:text-white'
                : 'text-slate-600 hover:bg-white/60'
          }`}
        >
          {m === 'question' && labels?.modeQuestion
            ? labels.modeQuestion
            : tg(`mode.${m}`)}
        </button>
      ))}
    </div>
  );

  // The mode toggle lives in the student list; the header holds it only while the list is collapsed.
  const headerExtras = (
    <>
      {statusChip}
      {railCollapsed && modeToggle(true)}
    </>
  );

  const autoAdvanceSwitch = (
    <ToggleRow
      layout="inline"
      size="xs"
      showLabels={false}
      anchor={tourTypeAttr('quiz-grading.auto-advance', 'quiz')}
      labelClassName="text-xs font-bold text-slate-700"
      label={tg('autoAdvance')}
      checked={autoAdvanceOn}
      onChange={toggleAutoAdvance}
    />
  );

  const footerNav = (
    <div className="flex items-center gap-2">
      {showAllGraded && (
        <StatusBadge tone="success" role="status">
          <CheckCircle2 aria-hidden className="h-3 w-3" />
          {tg('allGraded')}
        </StatusBadge>
      )}
      {autoAdvanceSwitch}
      <IconButton
        icon={<ChevronLeft aria-hidden className="h-4 w-4" />}
        label={tg('prev')}
        variant="muted"
        size="sm"
        shape="square"
        className="shrink-0 border border-slate-300"
        onClick={() => advance(-1)}
        {...tourTypeAttr('quiz-grading.advance-prev', 'quiz')}
        title={`${tg('prev')} (←)`}
      />
      <Button
        type="button"
        onClick={() => advance(1)}
        {...tourTypeAttr('quiz-grading.advance-next', 'quiz')}
        aria-label={tg('next')}
        title={`${tg('next')} (→)`}
        data-advance-armed={advanceArmed || undefined}
        textCase="sentence"
        size="sm"
        className="relative shrink-0 overflow-hidden"
      >
        <span
          aria-hidden
          data-testid="advance-fill"
          className={`absolute inset-0 origin-left bg-white/25 transition-transform ease-linear duration-900 motion-reduce:transition-none ${
            advanceArmed ? 'scale-x-100' : 'scale-x-0'
          }`}
        />
        <span className="relative">{tg('next')}</span>
        <ChevronRight aria-hidden className="relative h-4 w-4" />
      </Button>
      {advanceArmed && (
        <span role="status" className="sr-only">
          {tg('advancing')}
        </span>
      )}
    </div>
  );

  const railRows = students.map((entry, idx) => {
    const entryRow =
      mode === 'question'
        ? queue[idx]
        : queue.find((r) => r.responseKey === entry.responseKey);
    const entryTarget =
      entryRow?.targets.find(
        (x) => x.kind === 'media' && x.slot.slot === slotName
      ) ?? entryRow?.targets[0];
    const paper =
      entryTarget?.kind === 'text' && isPaperWrittenAnswer(entryTarget.entry);
    return {
      entry,
      paper,
      vocabulary: entryRow?.notCounted
        ? NOT_COUNTED_VOCABULARY
        : targetVocabulary(
            entryTarget,
            paper ? paperDocFor(entryRow?.responseKey)?.status : undefined,
            overrideAuto &&
              !!question &&
              !!entryTarget &&
              isOverrideTarget(question, entryTarget)
          ),
    };
  });
  // In question mode a row flags this question's marks; in student mode, any of the student's.
  const unsavedRows = new Set(
    [...unsavedMarkup.values()]
      .filter((u) => mode === 'student' || u.questionId === question.id)
      .map((u) => u.responseKey)
  );
  const gradedCount = railRows.filter(
    ({ vocabulary }) =>
      vocabulary.key.endsWith('.scored') ||
      vocabulary.key.endsWith('.overridden') ||
      vocabulary.key.endsWith('.auto-scored') ||
      vocabulary.key.endsWith('.excused') ||
      vocabulary.key.endsWith('.not-counted') ||
      vocabulary.key.endsWith('.not-attempted') ||
      vocabulary.key.endsWith('.paper-blank')
  ).length;
  const gradedCountLabel = tg('gradedCountLabel', {
    graded: gradedCount,
    total: railRows.length,
  });

  const normingFlag =
    renderNormingFlag &&
    target &&
    response &&
    question &&
    (isMedia ? !isUnavailable : !!studentAnswer)
      ? renderNormingFlag({
          responseKey: responseKeyOf(response),
          questionId: question.id,
          slot: targetSlot(target),
          isAudio: isMedia,
        })
      : null;

  return (
    <EditorModalShell
      isOpen
      allowPopOut
      title={title ?? tg('title')}
      headerExtras={headerExtras}
      isDirty={false}
      hideSaveButton
      hideHeaderClose
      headerAccent={headerAccent}
      footerEnd={footerNav}
      footerExtras={
        renderFooterActions ? (
          <GraderFooterSlot
            render={renderFooterActions}
            responseKey={responseKey}
            questionId={question?.id}
            flush={flushForFooter}
          />
        ) : undefined
      }
      onSave={() => undefined}
      onClose={handleClose}
      bodyClassName="p-0! overflow-hidden!"
      saveErrorMessage={false}
    >
      <p className="sr-only" aria-live="polite">
        {subtitle}
      </p>
      <div
        className="grid h-full min-h-0"
        style={{
          gridTemplateColumns: `${
            railCollapsed
              ? '3rem'
              : paneWidths.list !== null
                ? `clamp(${MIN_PANE_PX}px, ${paneWidths.list}px, 45%)`
                : 'minmax(180px, 1fr)'
          } 0px minmax(0, 2.4fr) 0px ${
            scoreCollapsed
              ? '3rem'
              : paneWidths.score !== null
                ? `clamp(${MIN_PANE_PX}px, ${paneWidths.score}px, 60%)`
                : 'minmax(0, 1.2fr)'
          }`,
        }}
      >
        {railCollapsed ? (
          <nav
            aria-label={tg('queueLabel')}
            className="flex flex-col items-center gap-2 border-r border-slate-200 bg-slate-100 py-2"
          >
            <IconButton
              icon={<PanelLeftOpen aria-hidden className="h-4 w-4" />}
              label={tg('expandList')}
              variant="muted"
              size="xs"
              shape="tight"
              onClick={toggleRail}
              {...tourTypeAttr('quiz-grading.rail-expand', 'quiz')}
              aria-expanded={false}
            />
            <p
              aria-label={gradedCountLabel}
              title={gradedCountLabel}
              className="text-center text-xs font-bold leading-tight text-slate-600 tabular-nums"
            >
              <span className="block text-sm text-slate-900">
                {gradedCount}
              </span>
              <span aria-hidden className="block text-slate-400">
                /{railRows.length}
              </span>
            </p>
          </nav>
        ) : (
          /* Left rail — the student queue. */
          <nav
            aria-label={tg('queueLabel')}
            className="overflow-y-auto border-r border-slate-200 bg-slate-100 pb-2"
          >
            <div className="sticky top-0 z-10 flex flex-col gap-2 border-b border-slate-200 bg-slate-100/95 px-3 pb-2 pt-3 backdrop-blur-sm">
              {showClassFilter && classFilterSelect}
              {modeToggle(false)}
              <div className="flex items-center gap-1">
                <IconButton
                  icon={<PanelLeftClose aria-hidden className="h-4 w-4" />}
                  label={tg('collapseList')}
                  variant="muted"
                  size="xs"
                  shape="tight"
                  onClick={toggleRail}
                  {...tourTypeAttr('quiz-grading.rail-collapse', 'quiz')}
                  aria-expanded
                />
                <SectionLabel
                  as="p"
                  size="micro"
                  tracking="wider"
                  space="none"
                  className="min-w-0 flex-1 truncate"
                >
                  <span title={gradedCountLabel}>
                    {tg('gradedCount', {
                      graded: gradedCount,
                      total: railRows.length,
                    })}
                  </span>
                </SectionLabel>
              </div>
            </div>
            <ul>
              {railRows.map(({ entry, paper, vocabulary }, idx) => {
                const entryTabSwitches = entry.response.tabSwitchWarnings ?? 0;
                return (
                  <li
                    key={entry.responseKey ?? idx}
                    className={`flex items-center gap-2 pr-4 text-sm transition-colors ${
                      idx === studentIdx
                        ? 'bg-brand-blue-primary font-bold text-white'
                        : 'text-slate-700 hover:bg-slate-200/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => selectStudent(idx)}
                      {...tourFieldAttr(
                        'quiz-grading.student-select',
                        'quiz',
                        String(idx)
                      )}
                      aria-current={idx === studentIdx ? 'true' : undefined}
                      className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 py-2 pl-4 text-left"
                    >
                      {/* Status chips drop under the name in a narrow list rather than split it mid-word. */}
                      <span className="min-w-28 flex-1 break-words">
                        {nameFor(entry.response)}
                      </span>
                      {unsavedRows.has(entry.responseKey ?? '') && (
                        <StatusBadge
                          tone="warn"
                          shape="tag"
                          className="shrink-0"
                          title={tg('unsavedMarks.rail')}
                        >
                          <Highlighter aria-hidden className="h-3 w-3" />
                          <span className="sr-only">
                            {tg('unsavedMarks.rail')}
                          </span>
                        </StatusBadge>
                      )}
                      {paper && paperBadge}
                      {vocabulary.key.endsWith('.scored') ? (
                        <span
                          className={`shrink-0 ${idx === studentIdx ? 'text-white' : 'text-emerald-600'}`}
                          title={t(vocabulary.key)}
                        >
                          <CheckCircle2 aria-hidden className="h-4 w-4" />
                          <span className="sr-only">{t(vocabulary.key)}</span>
                        </span>
                      ) : vocabulary.key.endsWith('.awaiting-grade') ? (
                        <span className="sr-only">{t(vocabulary.key)}</span>
                      ) : (
                        <span
                          className={`shrink-0 rounded-sm px-1.5 py-0.5 text-xxs uppercase tracking-wider ${vocabulary.chip}`}
                        >
                          {t(vocabulary.key)}
                        </span>
                      )}
                    </button>
                    {/* Badges with their own popover sit outside the row button. */}
                    {entryTabSwitches > 0 && (
                      <span className="inline-flex shrink-0">
                        <TabExitsPopover
                          exits={entry.response.tabExits}
                          warnings={entryTabSwitches}
                          studentName={nameFor(entry.response)}
                          completed={entry.response.status === 'completed'}
                          sessionEnded={false}
                        >
                          <StatusBadge
                            tone="warn"
                            shape="tag"
                            title={tg('tabSwitchesTitle', {
                              count: entryTabSwitches,
                            })}
                          >
                            <ShieldAlert aria-hidden className="h-3 w-3" />
                            <span aria-hidden>{entryTabSwitches}</span>
                            <span className="sr-only">
                              {tg('tabSwitches', { count: entryTabSwitches })}
                            </span>
                          </StatusBadge>
                        </TabExitsPopover>
                      </span>
                    )}
                    <span className="inline-flex shrink-0 empty:hidden">
                      <InputSignalsBadge
                        signals={entry.response.inputSignals}
                        completedAttempts={entry.response.completedAttempts}
                        completed={entry.response.status === 'completed'}
                        studentName={nameFor(entry.response)}
                      >
                        {(count, deviceOnly) => {
                          const SignIcon = deviceOnly
                            ? Monitor
                            : MousePointerClick;
                          return (
                            <span
                              className={`inline-flex items-center gap-0.5 rounded-sm px-1 py-0.5 text-xxs font-bold ${
                                deviceOnly
                                  ? 'bg-slate-200 text-slate-700'
                                  : 'bg-amber-100 text-amber-700'
                              }`}
                            >
                              <SignIcon aria-hidden className="h-3 w-3" />
                              {count}
                            </span>
                          );
                        }}
                      </InputSignalsBadge>
                    </span>
                  </li>
                );
              })}
            </ul>
          </nav>
        )}

        {railCollapsed ? (
          <div aria-hidden />
        ) : (
          <>
            {/* no-tour-anchor: a drag handle between panes, not a step a tour points at */}
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={tg('resizeList')}
              tabIndex={0}
              onPointerDown={(e) => startPaneDrag(e, 'list')}
              onPointerMove={movePaneDrag}
              onPointerUp={endPaneDrag}
              onPointerCancel={endPaneDrag}
              onDoubleClick={() => resetPane('list')}
              onKeyDown={(e) => paneKeyDown(e, 'list')}
              className="group relative z-20 -mx-1.5 w-3 cursor-col-resize touch-none select-none focus-visible:outline-none"
            >
              <span
                aria-hidden
                className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-transparent transition-colors touch:bg-slate-300 touch:group-active:bg-brand-blue-primary touch:group-focus-visible:bg-brand-blue-primary group-hover:bg-brand-blue-primary/40 group-focus-visible:bg-brand-blue-primary group-active:bg-brand-blue-primary"
              />
            </div>
          </>
        )}

        {/* Center — the response itself. */}
        <section className="overflow-y-auto bg-white">
          <div className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 px-6 py-3 backdrop-blur-sm">
            <SectionLabel
              as="div"
              size="micro"
              tracking="wider"
              block={false}
              className="flex items-center gap-1.5 mb-1"
            >
              {labels?.questionLabel ?? tg('questionLabel')}
              {!question.recording &&
              !isFreeResponseType(question.type) ? null : (
                <>
                  <span className="text-slate-300">·</span>
                  {question.recording?.mode === 'whiteboard' ? (
                    <PenTool aria-hidden className="h-3 w-3" />
                  ) : question.recording ? (
                    <Mic aria-hidden className="h-3 w-3" />
                  ) : (
                    <Pencil aria-hidden className="h-3 w-3" />
                  )}
                  <span>
                    {tg(
                      question.recording?.mode === 'whiteboard'
                        ? 'format.whiteboard'
                        : question.recording
                          ? 'format.spoken'
                          : 'format.typed'
                    )}
                  </span>
                </>
              )}
              <span
                role="group"
                aria-label={labels?.questionLabel ?? tg('questionLabel')}
                className="ml-auto inline-flex items-center gap-0.5 normal-case tracking-normal"
              >
                <IconButton
                  icon={<ChevronLeft aria-hidden className="h-4 w-4" />}
                  label={tg('prevQuestion')}
                  variant="muted"
                  size="xs"
                  shape="tight"
                  onClick={goPrevQuestion}
                  disabled={questionIdx === 0}
                  {...tourTypeAttr('quiz-grading.question-prev', 'quiz')}
                />
                <span className="min-w-18 text-center text-xs font-bold text-slate-700">
                  {labels?.questionStep
                    ? labels.questionStep(
                        questionIdx + 1,
                        questions.length,
                        responseKey
                      )
                    : tg('questionStep', {
                        index: questionIdx + 1,
                        total: questions.length,
                      })}
                </span>
                <IconButton
                  icon={<ChevronRight aria-hidden className="h-4 w-4" />}
                  label={tg('nextQuestion')}
                  variant="muted"
                  size="xs"
                  shape="tight"
                  onClick={goNextQuestion}
                  disabled={questionIdx >= questions.length - 1}
                  {...tourTypeAttr('quiz-grading.question-next', 'quiz')}
                />
              </span>
            </SectionLabel>
            {question.promptAudio && (
              <QuestionAudioButton audio={question.promptAudio} size="small" />
            )}
            <p className="text-sm font-semibold leading-snug text-slate-900">
              <PromptText text={promptLabel(question)} />
            </p>
            <CollapsibleStimuli
              stimuli={resolveStimuli(
                stimulusIdsForResponse(
                  question,
                  response?.studentUid,
                  overridesBySourcedId,
                  targetRefKeyByStudentUid,
                  response?.modificationLevel
                ),
                quiz.stimuli
              )}
            />
          </div>

          <div className="flex flex-col gap-4 p-6">
            {studentStatusRow}
            {extraSection && (
              <div className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2">
                <CountedChoicesPicker
                  sectionId={extraSection.sectionId}
                  sectionTitle={extraSection.title}
                  count={extraSection.count}
                  options={extraSection.options}
                  counted={extraSection.counted}
                  teacherPicked={extraSection.teacherPicked}
                  onSave={(ids) => saveCounted(extraSection.sectionId, ids)}
                />
                {row?.notCounted && extraSection.count === 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      void saveCounted(extraSection.sectionId, [question.id])
                    }
                    {...tourTypeAttr('quiz-grading.count-instead', 'quiz')}
                    className="touch-target-expand relative rounded-md border border-slate-300 px-2.5 py-1 text-xs font-bold text-brand-blue-primary hover:bg-slate-50"
                  >
                    {tg('countInstead')}
                  </button>
                )}
              </div>
            )}
            {!target && (
              <div className="rounded-lg border border-slate-200 bg-white p-5 text-sm italic text-slate-500">
                {tg('noAnswersOnQuestion')}
              </div>
            )}

            {mediaTargets.length > 1 && slot && (
              <div
                role="group"
                aria-label={tg('slotLabel')}
                className="flex items-center gap-1 rounded-xl bg-slate-200/70 p-1"
              >
                {mediaTargets.map((x) =>
                  x.kind === 'media' ? (
                    <button
                      key={x.slot.slot}
                      type="button"
                      onClick={() => selectSlot(x.slot.slot)}
                      {...tourFieldAttr(
                        'quiz-grading.slot-tab',
                        'quiz',
                        x.slot.slot
                      )}
                      aria-pressed={x.slot.slot === slot.slot}
                      className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                        x.slot.slot === slot.slot
                          ? 'bg-white text-brand-blue-dark shadow-xs'
                          : 'text-slate-600 hover:bg-white/60'
                      }`}
                    >
                      {tg(`slot.${x.slot.slot}`)}
                    </button>
                  ) : null
                )}
              </div>
            )}

            {target && !isMedia && (
              <>
                {isPaperAnswer &&
                  textEntry &&
                  resolvePaperCrop &&
                  sessionId &&
                  responseKey && (
                    <PaperCropPanel
                      key={`${targetKey}::${textEntry.paperScanId ?? ''}`}
                      questionNumber={
                        quiz.questions.findIndex((q) => q.id === question.id) +
                        1
                      }
                      sessionId={sessionId}
                      responseKey={responseKey}
                      questionId={question.id}
                      answer={textEntry}
                      privateDoc={privateDoc}
                      archive={
                        paperCrop
                          ? response?.artifactArchive?.[paperCrop.id]
                          : undefined
                      }
                      hasSnapshot={!!savedGrade?.gradingSnapshot}
                      resolveCrop={resolvePaperCrop}
                      actions={paperActions}
                      onConnectDrive={onConnectDrive}
                      markup={
                        answerBox.status === 'off'
                          ? undefined
                          : {
                              items: draftMarkup,
                              onChange: handleMarkupChange,
                              box: answerBox,
                              onActivity: holdAdvance,
                              needsScore: markupDirty && !complete,
                              savedComments,
                              earlierScan: earlierScan
                                ? { onLooksRight: handleLooksRight }
                                : undefined,
                            }
                      }
                    />
                  )}
                {paperScan.status === 'ready' && (
                  <PaperScanPanel
                    scan={paperScan}
                    view={mode === 'student' ? 'page' : 'question'}
                  />
                )}
                {!paperBubbleFix && (studentAnswer || !isPaperAnswer) && (
                  <div className="-mt-2 flex flex-wrap items-baseline gap-2">
                    <SectionLabel
                      as="h4"
                      size="micro"
                      tracking="wider"
                      space="none"
                    >
                      {tg('responseLabel')}
                    </SectionLabel>
                    {!autoTarget && (
                      <span
                        className={`font-mono text-xs ${outsideWordRange ? 'text-amber-700' : 'text-slate-500'}`}
                      >
                        {wordCounterLabel(answerWordCount, question)}
                      </span>
                    )}
                    {textEntry?.timedOutUnderMinimum && (
                      <StatusBadge tone="warn" shape="tag">
                        <Clock aria-hidden className="h-3 w-3" />
                        {tg('timedOutUnderMinimum')}
                      </StatusBadge>
                    )}
                    {onLive &&
                      !!textEntry &&
                      (response?.dictated ?? []).includes(
                        textEntry.questionId
                      ) && (
                        <StatusBadge tone="neutral" shape="tag">
                          <Mic aria-hidden className="h-3 w-3" />
                          {tg('dictated', { defaultValue: 'Dictated' })}
                        </StatusBadge>
                      )}
                    {gradedChip}
                  </div>
                )}
                {paperBubbleFix ? null : showPlayback && recordView != null ? (
                  <div key={targetKey}>{recordView}</div>
                ) : showPlayback && writingPlayback ? (
                  <AnswerWritingPlayback
                    key={targetKey}
                    playback={writingPlayback}
                  />
                ) : studentAnswer ? (
                  <ResponseQuotesFrame showQuotes={showQuotes}>
                    <AnnotatedResponseView
                      key={hydrateKey}
                      mode="edit"
                      snapshot={snapshotForList}
                      annotations={draftAnnotations}
                      authorUid={teacherUid}
                      onChange={handleAnnotationsChange}
                      activeId={activeAnnotationId}
                      onActiveIdChange={setActiveAnnotationId}
                      rubric={taggableRubric}
                      autoTagSingleStrand
                    />
                  </ResponseQuotesFrame>
                ) : isPaperAnswer ? null : (
                  <div className="rounded-lg border border-slate-200 bg-white p-5 text-sm italic text-slate-500">
                    {tg('noTextAnswer')}
                  </div>
                )}
                {!paperBubbleFix && (studentAnswer || hasReplay) && (
                  <div className="-mt-2 flex flex-wrap items-start justify-end gap-1">
                    {!isMedia && normingFlag && (
                      <div className="mr-auto">{normingFlag}</div>
                    )}
                    {studentAnswer &&
                      !showPlayback &&
                      hasPassageQuotes(snapshotForList) && (
                        <ShowQuotesButton
                          pressed={showQuotes}
                          onToggle={() => setShowQuotes((v) => !v)}
                        />
                      )}
                    {hasReplay && (
                      <button
                        type="button"
                        onClick={() =>
                          setPlaybackOpenKey(showPlayback ? null : targetKey)
                        }
                        aria-pressed={showPlayback}
                        title={
                          recordView != null
                            ? undefined
                            : tg('writingPlaybackHint')
                        }
                        {...(recordView != null
                          ? writingRecord?.anchor
                          : tourTypeAttr(
                              'quiz-grading.writing-playback',
                              'quiz'
                            ))}
                        className={`touch-target-expand relative inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs font-semibold transition-colors ${
                          showPlayback
                            ? 'bg-brand-blue-primary/10 text-brand-blue-dark'
                            : 'text-brand-blue-primary hover:bg-slate-200 hover:text-brand-blue-dark'
                        }`}
                      >
                        <History aria-hidden className="h-3.5 w-3.5" />
                        {showPlayback
                          ? tg('backToAnswer')
                          : recordView != null && writingRecord
                            ? writingRecord.label
                            : tg('writingPlayback')}
                      </button>
                    )}
                    {studentAnswer && (
                      <CopyTextButton
                        html={snapshotForList}
                        label={tg('copyResponse')}
                        copiedLabel={tg('copied')}
                        caption={tg('copy')}
                        anchor={tourTypeAttr(
                          'quiz-grading.copy-response',
                          'quiz'
                        )}
                        className="touch-target-expand relative inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs font-semibold text-slate-500 transition-colors hover:bg-slate-200 hover:text-slate-700 disabled:opacity-30"
                      />
                    )}
                  </div>
                )}
                {showBackTranslation && (
                  <BackTranslationPanel
                    key={`${targetKey}::${answerLocale}::${studentAnswerPlainText}`}
                    text={studentAnswerPlainText}
                    locale={answerLocale as string}
                    cache={response?.backTranslations}
                    translatedRubric={rubricCriteriaCount > 0}
                    onSave={(hash, entry) =>
                      backTranslationResponseKey && onSaveBackTranslation
                        ? onSaveBackTranslation(
                            backTranslationResponseKey,
                            hash,
                            entry
                          )
                        : Promise.resolve()
                    }
                  />
                )}
              </>
            )}

            {isMedia &&
              onLive &&
              target &&
              targetSlot(target) === 'primary' &&
              response &&
              question &&
              renderUploadAudio && (
                <div className="flex justify-end empty:hidden">
                  {renderUploadAudio({
                    responseKey: responseKeyOf(response),
                    questionId: question.id,
                  })}
                </div>
              )}

            {isMedia && isUnavailable && (
              <div className="rounded-2xl border border-slate-200 bg-white p-5">
                <h3 className="text-sm font-bold text-slate-900">
                  {slot?.unavailableReason === 'device-gated'
                    ? tg('unavailable.deviceGatedTitle')
                    : slot?.unavailableReason === 'no-response'
                      ? tg('unavailable.noResponseTitle')
                      : tg('unavailable.title')}
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-slate-600">
                  {slot?.unavailableReason === 'device-gated'
                    ? tg('unavailable.deviceGatedBody')
                    : slot?.unavailableReason === 'no-response'
                      ? tg('unavailable.noResponseBody')
                      : tg('unavailable.body')}
                </p>
                <div className="mt-4 grid gap-2 sm:grid-cols-3">
                  {(['excuse', 'blank', 'substitute'] as const).map(
                    (choice) => (
                      <button
                        key={choice}
                        type="button"
                        onClick={() => {
                          editSourceRef.current = 'adjudication';
                          setAdjudication(choice);
                        }}
                        aria-pressed={adjudication === choice}
                        {...tourFieldAttr(
                          'quiz-grading.unavailable-choice',
                          'quiz',
                          choice
                        )}
                        className={`rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 ${
                          adjudication === choice
                            ? 'border-brand-blue-primary bg-brand-blue-primary/5 ring-1 ring-brand-blue-primary'
                            : 'border-slate-300 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <span className="block text-sm font-bold text-slate-900">
                          {tg(`unavailable.${choice}`)}
                        </span>
                        <span className="mt-0.5 block text-xs leading-snug text-slate-500">
                          {tg(
                            choice === 'substitute' &&
                              question.recording?.mode === 'whiteboard'
                              ? 'unavailable.substituteHelpWhiteboard'
                              : `unavailable.${choice}Help`
                          )}
                        </span>
                      </button>
                    )
                  )}
                </div>
                {substituteNoteMissing && (
                  <p
                    role="alert"
                    className="mt-3 rounded-lg bg-brand-red-lighter/40 px-3 py-2 text-xs font-bold text-brand-red-dark"
                  >
                    {tg('errors.noteRequired')}
                  </p>
                )}
              </div>
            )}

            {isMedia &&
              !isUnavailable &&
              (activeTake?.micState === 'denied' ||
                activeTake?.micState === 'unavailable') && (
                <StatusBadge tone="neutral" shape="tag" className="w-fit">
                  <MicOff aria-hidden className="h-3 w-3" />
                  {tg(`takes.mic.${activeTake.micState}`)}
                </StatusBadge>
              )}

            {isMedia &&
              !isUnavailable &&
              activeTake?.whiteboard &&
              resolveTakeUrl && (
                <WhiteboardAnnotatedResponseView
                  key={takeKey}
                  take={activeTake}
                  resolveTakeUrl={resolveTakeUrl}
                  startingPage={question.recording?.startingPage}
                  annotations={draftAnnotations}
                  onChange={handleAnnotationsChange}
                  authorUid={teacherUid}
                  activeId={activeAnnotationId}
                  onActiveIdChange={setActiveAnnotationId}
                  rubric={taggableRubric}
                  seekToMs={seek.ms}
                  seekNonce={seek.nonce}
                />
              )}

            {isMedia && !isUnavailable && !activeTake?.whiteboard && (
              <AudioAnnotatedResponseView
                key={takeKey}
                src={takeUrl}
                durationMs={activeTake?.artifact.durationMs ?? 0}
                loading={loadingTake}
                error={takeError}
                unplayableReason={unplayable}
                onRetryLoad={
                  driveFileId ? () => setReloadNonce((n) => n + 1) : undefined
                }
                annotations={draftAnnotations}
                onChange={handleAnnotationsChange}
                authorUid={teacherUid}
                activeId={activeAnnotationId}
                onActiveIdChange={setActiveAnnotationId}
                disabled={false}
                rubric={taggableRubric}
                seekToMs={seek.ms}
                seekNonce={seek.nonce}
              />
            )}

            {isMedia && normingFlag}

            {renderAnswerNotes &&
              response &&
              question &&
              renderAnswerNotes({
                responseKey: responseKeyOf(response),
                questionId: question.id,
              })}
          </div>
        </section>

        {/* Right rail — rubric, score, comment, takes or highlights. */}
        {scoreCollapsed ? (
          <>
            <div aria-hidden />
            <div className="flex flex-col items-center gap-2 border-l border-slate-200 bg-white py-2">
              <IconButton
                icon={<PanelRightOpen aria-hidden className="h-4 w-4" />}
                label={tg('expandScore')}
                variant="muted"
                size="xs"
                shape="tight"
                onClick={toggleScore}
                {...tourTypeAttr('quiz-grading.score-expand', 'quiz')}
                aria-expanded={false}
              />
              {target && showPoints && (
                <p
                  title={`${pointsInput || '0'} / ${maxPoints}`}
                  className="text-center text-xs font-bold leading-tight text-slate-600 tabular-nums"
                >
                  <span className="block text-sm text-emerald-800">
                    {pointsInput || '0'}
                  </span>
                  <span className="block text-slate-400">/{maxPoints}</span>
                </p>
              )}
            </div>
          </>
        ) : (
          /* no-tour-anchor: a drag handle between panes, not a step a tour points at */
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={tg('resizeScore')}
            tabIndex={0}
            onPointerDown={(e) => startPaneDrag(e, 'score')}
            onPointerMove={movePaneDrag}
            onPointerUp={endPaneDrag}
            onPointerCancel={endPaneDrag}
            onDoubleClick={() => resetPane('score')}
            onKeyDown={(e) => paneKeyDown(e, 'score')}
            className="group relative z-20 -mx-1.5 w-3 cursor-col-resize touch-none select-none focus-visible:outline-none"
          >
            <span
              aria-hidden
              className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-transparent transition-colors touch:bg-slate-300 touch:group-active:bg-brand-blue-primary touch:group-focus-visible:bg-brand-blue-primary group-hover:bg-brand-blue-primary/40 group-focus-visible:bg-brand-blue-primary group-active:bg-brand-blue-primary"
            />
          </div>
        )}

        {/* Hidden, not unmounted, so unsaved rubric picks survive a collapse. */}
        <aside
          ref={railRef}
          className={`flex-col gap-5 overflow-y-auto border-l border-slate-200 bg-white p-5 ${
            scoreCollapsed ? 'hidden' : 'flex'
          }`}
        >
          {!(target && showPoints) && (
            <div className="-mb-3 flex justify-end">{scoreCollapseButton}</div>
          )}
          {target && showPoints && (
            <div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <label
                  htmlFor="grade-points"
                  className="text-lg font-bold uppercase tracking-wider text-slate-500"
                >
                  {tg('points')}
                </label>
                <div className="flex min-w-0 max-w-full items-center gap-3">
                  <input
                    id="grade-points"
                    type="number"
                    inputMode="decimal"
                    step="0.5"
                    min={0}
                    max={maxPoints}
                    value={pointsInput}
                    onChange={(e) => {
                      editSourceRef.current = 'points';
                      setPointsInput(e.target.value);
                    }}
                    onKeyDown={handlePointsKeyDown}
                    {...tourTypeAttr('quiz-grading.points', 'quiz')}
                    aria-invalid={pointsOutOfRange || undefined}
                    className="w-28 min-w-0 shrink rounded-lg border-2 border-emerald-500/30 bg-white px-3 py-2 text-lg font-bold text-emerald-800 focus:border-emerald-500 focus:outline-hidden aria-[invalid]:border-brand-red-primary/60"
                    placeholder={
                      autoPoints !== null
                        ? String(Math.round(autoPoints * 100) / 100)
                        : '0'
                    }
                  />
                  <span className="whitespace-nowrap font-mono text-base text-slate-500">
                    / {maxPoints}
                  </span>
                  {paperOverridden ? (
                    <PaperScoreNote
                      onClearOverride={handleClearPaperOverride}
                    />
                  ) : (
                    autoPoints !== null &&
                    savedGrade?.override &&
                    onClearGrade && (
                      <PaperScoreNote
                        onClearOverride={() => void handleUndoExcuse()}
                        anchor={tourTypeAttr(
                          'quiz-grading.reset-to-auto',
                          'quiz'
                        )}
                        disabled={clearing}
                      />
                    )
                  )}
                </div>
                <div className="ml-auto">{scoreCollapseButton}</div>
              </div>
              {pointsOutOfRange && (
                <p className="mt-1.5 text-xs font-bold text-brand-red-dark">
                  {tg('errors.range', { max: maxPoints })}
                </p>
              )}
              {target &&
                showPoints &&
                effectiveRubric &&
                slot?.slot !== 'addendum' && (
                  <div className="mt-4">
                    <RubricScoringPanel
                      key={`${targetKey}::${effectiveRubric.criteria.map((c) => c.levels.map((l) => l.points).join(',')).join('|')}::${savedGrade?.paperRubric?.scanId ?? ''}::${rubricReset}`}
                      rubric={effectiveRubric}
                      maxPoints={maxPoints}
                      initialScores={
                        rubricReset > 0
                          ? draftRubricScores
                          : savedGrade?.rubricScores
                      }
                      onChange={handleRubricScoresChange}
                      overrideNote={
                        resolvedRubric.overrideMode === 'rubric'
                          ? tg('rubricOverrideNote')
                          : undefined
                      }
                      tagCounts={tagCounts}
                      tagCommentCounts={tagCommentCounts}
                      onJumpToTagged={handleJumpToTagged}
                      tagCountKind={isMedia ? 'note' : 'highlight'}
                      onSaveRubric={onSaveRubric}
                      hideTotal
                    />
                  </div>
                )}
              {target &&
                showPoints &&
                canAttachRubric &&
                slot?.slot !== 'addendum' && (
                  <Button
                    type="button"
                    onClick={() => setAttachingRubric(true)}
                    {...tourTypeAttr('quiz-grading.attach-rubric', 'quiz')}
                    variant="outline"
                    textCase="sentence"
                    className="mt-4"
                  >
                    <Plus aria-hidden className="h-4 w-4" />
                    {tg('attachRubric')}
                  </Button>
                )}
              {target &&
                showPoints &&
                resolvedRubric.overrideMode === 'points' && (
                  <p className="-mb-2 text-xs italic text-slate-500">
                    {tg('pointsOverrideNote')}
                  </p>
                )}
            </div>
          )}

          {target && (
            <div>
              <SectionLabel
                size="sm"
                tracking="wider"
                space="md"
                htmlFor="grade-comment"
              >
                {isUnavailable && adjudication === 'substitute'
                  ? tg('substituteNote')
                  : tg('comment')}
              </SectionLabel>
              <div className="relative">
                <TextAreaField
                  id="grade-comment"
                  inputRef={commentRef}
                  value={comment}
                  onChange={(v) => {
                    editSourceRef.current = 'comment';
                    setComment(v);
                  }}
                  rows={5}
                  aria-required={adjudication === 'substitute'}
                  anchor={tourTypeAttr('quiz-grading.comment', 'quiz')}
                  placeholder={tg('commentPlaceholder')}
                  resize="none"
                  className={commentBank ? 'pr-11' : undefined}
                />
                <div className="absolute right-2 bottom-2">
                  <CommentBankInsert
                    onInsert={(text) => {
                      const el = commentRef.current;
                      const at = el?.selectionStart ?? comment.length;
                      const end = el?.selectionEnd ?? at;
                      const before = comment.slice(0, at);
                      const pad = before && !/\s$/.test(before) ? ' ' : '';
                      editSourceRef.current = 'comment';
                      setComment(before + pad + text + comment.slice(end));
                      el?.focus();
                    }}
                  />
                </div>
              </div>
            </div>
          )}

          {target && !isMedia && paperBubbleFix}

          {target && isMedia && bankCounts.length > 0 && (
            <div
              role="group"
              aria-label={t('commentBank.title', 'Comment bank')}
              className="flex flex-wrap gap-1.5"
            >
              {bankCounts.map(({ tag, count }) => (
                <Button
                  key={tag.itemId}
                  type="button"
                  {...tourFieldAttr(
                    'quiz-grading.bank-count',
                    'quiz',
                    tag.itemId
                  )}
                  variant="outline"
                  size="xs"
                  textCase="sentence"
                  title={t('commentBank.jump', 'Go to the next highlight')}
                  onClick={() => handleJumpToBankItem(tag.itemId)}
                >
                  {bankTagLabel(tag, commentBank?.bank)}
                  <span className="tabular-nums text-slate-500">{count}</span>
                </Button>
              ))}
            </div>
          )}

          {target && !isMedia && !autoTarget && (
            <div className="border-t border-slate-200 pt-3">
              <SectionLabel as="h4" size="sm" tracking="wider" space="md">
                {tg('highlights', { count: draftAnnotations.length })}
              </SectionLabel>
              {bankCounts.length > 0 && (
                <div
                  role="group"
                  aria-label={t('commentBank.title', 'Comment bank')}
                  className="mb-2 flex flex-wrap gap-1.5"
                >
                  {bankCounts.map(({ tag, count }) => (
                    <Button
                      key={tag.itemId}
                      type="button"
                      {...tourFieldAttr(
                        'quiz-grading.bank-count',
                        'quiz',
                        tag.itemId
                      )}
                      variant="outline"
                      size="xs"
                      textCase="sentence"
                      title={t('commentBank.jump', 'Go to the next highlight')}
                      onClick={() => handleJumpToBankItem(tag.itemId)}
                    >
                      {bankTagLabel(tag, commentBank?.bank)}
                      <span className="tabular-nums text-slate-500">
                        {count}
                      </span>
                    </Button>
                  ))}
                </div>
              )}
              <AnnotationsList
                annotations={draftAnnotations}
                snapshot={snapshotForList}
                activeId={activeAnnotationId}
                onSelect={setActiveAnnotationId}
                emptyHint={tg('highlightsEmpty')}
                noCommentHint={tg('highlightNoComment')}
                rubric={taggableRubric}
              />
            </div>
          )}

          {allowExcuse && target && !isMedia && !savedGrade?.excused && (
            <Button
              type="button"
              onClick={handleExcuse}
              {...tourTypeAttr('quiz-grading.excuse', 'quiz')}
              title={tg('unavailable.excuseHelp')}
              variant="outline"
              textCase="sentence"
              size="sm"
              className="self-start"
            >
              <Ban aria-hidden className="h-3.5 w-3.5" />
              {tg('unavailable.excuse')}
            </Button>
          )}

          {savedGrade?.excused && (
            <div className="rounded-lg bg-slate-100 px-3 py-2">
              <p className="flex items-center gap-2 text-xs font-bold text-slate-600">
                <Ban aria-hidden className="h-3.5 w-3.5" />
                {tg('excusedNote')}
              </p>
              {onClearGrade && (
                <Button
                  type="button"
                  onClick={handleUndoExcuse}
                  {...tourTypeAttr('quiz-grading.undo-excuse', 'quiz')}
                  disabled={clearing}
                  variant="outline"
                  textCase="sentence"
                  size="sm"
                  className="mt-2"
                >
                  <Undo2 aria-hidden className="h-3.5 w-3.5" />
                  {tg('undoExcuse')}
                </Button>
              )}
            </div>
          )}

          {saveError && (
            <div
              role="alert"
              className="rounded-lg border border-brand-red-primary/20 bg-brand-red-lighter/40 p-2.5 text-xs font-bold text-brand-red-dark"
            >
              {saveError}
            </div>
          )}
        </aside>
      </div>
      {attachingRubric && onAttachRubric && question && (
        <RubricBuilderPanel
          questionId={question.id}
          teacherUid={teacherUid}
          fitTotal={maxPoints}
          onAttach={async (rubric) => {
            await onAttachRubric(question.id, rubric);
            setAttachingRubric(false);
          }}
          onDetach={() => setAttachingRubric(false)}
          onClose={() => setAttachingRubric(false)}
        />
      )}
    </EditorModalShell>
  );
};

/** Scannable list of every highlight on the active typed answer. */
const AnnotationsList: React.FC<{
  annotations: WrittenAnswerAnnotation[];
  snapshot: string;
  activeId: string | null;
  onSelect: (id: string) => void;
  emptyHint: string;
  noCommentHint: string;
  rubric?: Rubric;
}> = ({
  annotations,
  snapshot,
  activeId,
  onSelect,
  emptyHint,
  noCommentHint,
  rubric,
}) => {
  const bank = useContext(CommentBankContext)?.bank;
  // Offsets index `htmlToPlainText`'s projection, not `textContent`.
  const plaintext = useMemo(() => htmlToPlainText(snapshot), [snapshot]);
  if (annotations.length === 0) {
    return (
      <p className="text-xs italic leading-relaxed text-slate-500">
        {emptyHint}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      {annotations.map((a, index) => {
        const snippet = plaintext.slice(a.from, a.to);
        const truncated =
          snippet.length > 60 ? `${snippet.slice(0, 60)}…` : snippet;
        const isActive = a.id === activeId;
        return (
          <button
            key={a.id}
            type="button"
            onClick={() => onSelect(a.id)}
            {...tourFieldAttr(
              'quiz-grading.highlight-select',
              'quiz',
              String(index)
            )}
            className={`rounded-lg border p-2 text-left text-xs leading-relaxed transition-colors ${
              isActive
                ? 'border-violet-400 bg-violet-50'
                : 'border-slate-200 bg-slate-50 hover:bg-slate-100'
            }`}
          >
            <span
              className={`inline-block rounded-sm px-1.5 ${highlightClass(a.highlightColor)} pointer-events-none`}
            >
              {truncated || 'highlight'}
            </span>
            <RubricStrandPills
              tags={a.rubricCriteria}
              rubric={rubric}
              className="mt-1"
            />
            <CommentBankPills
              tags={a.bankComments}
              bank={bank}
              className="mt-1"
            />
            {a.comment ? (
              <span className="mt-1 block text-slate-700">{a.comment}</span>
            ) : (
              // A tagged highlight already says something; the "add a
              // comment" nudge is only for a bare one.
              !a.rubricCriteria?.length &&
              !a.bankComments?.length && (
                <span className="mt-1 block italic text-slate-400">
                  {noCommentHint}
                </span>
              )
            )}
          </button>
        );
      })}
    </div>
  );
};

export default FreeResponseGrader;
