import { BubbleLetterButton } from '@/components/quiz/paper/BubbleLetterButton';
import { SettingsRow } from '@/components/common/SettingsRow';
import { Button } from '@/components/common/Button';
import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CloudDownload,
  FileUp,
  History,
  ScanLine,
  Tag,
  X,
} from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { TargetChips } from '@/components/quiz/targets/TargetChips';
import { TargetPicker } from '@/components/quiz/targets/TargetPicker';
import type {
  ClassRoster,
  PaperBatch,
  PaperPendingReview,
  PaperPendingWritten,
  PaperRectMm,
  PaperSeatAssignment,
  QuestionTargetTag,
  QuizAssignment,
  QuizData,
} from '@/types';
import {
  createCropUploader,
  indexedDbCropStore,
  keptPageKey,
  writtenCropKey,
  type CropStore,
  type CropUploader,
  type CropUploadStatus,
  type KeptPage,
  type KeptPageSet,
  type WrittenCrop,
} from '@/utils/paperCropStore';
import {
  assemblePaperScan,
  printedScoreTotal,
  recheckScore,
  sheetPageCount,
  sheetRowOf,
  skipSheetPage,
  hasScoreDoubt,
  hasRubricDoubt,
  type AssembledSheet,
  type SheetRubric,
  type SheetRubricPick,
  type AssembleResult,
  type SheetWritten,
  type ScannedPage,
} from '@/utils/paperImportAssemble';
import {
  applyKeyToQuiz,
  buildImportPayload,
  findStudent,
  keySheetChoices,
  paperImportRequestFields,
  sheetRowInfos,
  sheetRowQuestionIds,
  type ImportPaperCollision,
  type ImportPaperResponsesResult,
  type ImportPaperSheetPayload,
} from '@/utils/paperImportPlan';
import type { PaperImportQuota } from '@/utils/paperImportQuota';
import {
  applyTargetsToQuiz,
  fromPendingReview,
  pendingReviewMatches,
  targetsFromQuiz,
  toPendingReview,
} from '@/utils/paperReviewState';
import {
  cropWrittenBlob,
  encodeWrittenCrop,
  keptPageBlob,
  rasterizeScan,
  stackGrayCrops,
  type RasterizedPage,
} from '@/utils/paperScanRaster';
import { CHOICE_LETTERS, paperGridOf } from '@/utils/paperSheetLayout';
import { mcItemsOf } from '@/utils/paperPageMap';
import { rubricItemsOf } from '@/utils/paperRubricPage';
import { seatQuestionId } from '@/utils/paperSheetVersions';
import { paperBatchTag } from '@/utils/paperSheetMarker';
import { isPaperKeySeat } from '@/utils/paperSheetPlan';
import { printedGroupLabel } from '@/utils/paperPrintedVersions';
import {
  blankWrittenCrop,
  cropWrittenBox,
  readPaperPage,
  type GrayCrop,
} from '@/utils/paperSheetReader';
import {
  paperCropStoragePath,
  paperPageStoragePath,
  type PaperKeptPagePayload,
  type PaperKeptPagesRequestField,
} from '@/utils/paperWritten';
import { overAnsweredSections, sessionSectionsFor } from '@/utils/quizSections';
import {
  reasonOf,
  reviewRowsOf,
  rowsToCheckCount,
  type RowCheck,
} from '@/utils/paperRowsToCheck';
import { lastFirst } from '@/functions/src/shared/studentName';
import { Checkbox } from '@/components/common/Checkbox';
import { IconButton } from '@/components/common/IconButton';
import { Select } from '@/components/common/Select';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Spinner } from '@/components/common/Spinner';
import { formatMonthDayYear } from '@/utils/formatDates';
import { countOf } from '@/utils/countOf';

const IMPORT_CHUNK = 200;
const SAVE_DELAY_MS = 600;
const KEEP_ENCODES_IN_FLIGHT = 2;

export interface PaperImportRequestExtra extends PaperKeptPagesRequestField {
  layoutVersion?: 2;
  scanId?: string;
}

export interface PaperImportWrittenResult {
  keptWritten?: { seat: number; questionId: string }[];
  keptScores?: {
    seat: number;
    questionId: string;
    score: number;
    reason?: 'scaled';
  }[];
  keptRubrics?: { seat: number; questionId: string }[];
  skippedRubrics?: {
    seat: number;
    questionId: string;
    criterionId: string;
  }[];
  jobsCreated?: number;
  pagesQueued?: number;
  pagesOverQuota?: number;
}

type ImportResult = ImportPaperResponsesResult & PaperImportWrittenResult;

const keptListsOf = (
  ...parts: PaperImportWrittenResult[]
): Required<
  Pick<
    PaperImportWrittenResult,
    'keptWritten' | 'keptScores' | 'keptRubrics' | 'skippedRubrics'
  >
> => ({
  keptWritten: parts.flatMap((p) => p.keptWritten ?? []),
  keptScores: parts.flatMap((p) => p.keptScores ?? []),
  keptRubrics: parts.flatMap((p) => p.keptRubrics ?? []),
  skippedRubrics: parts.flatMap((p) => p.skippedRubrics ?? []),
});

interface PaperImportModalProps {
  quiz: QuizData;
  uid?: string;
  batches: PaperBatch[];
  rosters: ClassRoster[];
  assignments: QuizAssignment[];
  onCreateAssignment?: (batchId: string) => Promise<string>;
  lockedAssignmentId?: string;
  onImported?: (assignmentId: string) => void;
  onImport: (
    batchId: string,
    assignmentId: string,
    sheets: ImportPaperSheetPayload[],
    extra: PaperImportRequestExtra
  ) => Promise<ImportResult>;
  onUploadCrop?: (path: string, blob: Blob) => Promise<void>;
  loadRemoteCrop?: (path: string) => Promise<string | null>;
  canKeepPages?: boolean;
  onArchiveKeptPages?: (scanId: string) => Promise<void>;
  driveConnected?: boolean;
  checkQuota?: () => Promise<PaperImportQuota>;
  onSaveQuiz: (quiz: QuizData) => Promise<void>;
  onSavePending?: (
    batchId: string,
    review: PaperPendingReview | null
  ) => Promise<void>;
  onPickFromDrive?: () => Promise<File | null>;
  onClose: () => void;
  onError: (message: string) => void;
  rasterize?: (file: Blob) => AsyncGenerator<RasterizedPage>;
  readPage?: typeof readPaperPage;
  cropWritten?: typeof cropWrittenBlob;
  keepPage?: typeof keptPageBlob;
  cropStore?: CropStore;
}

type PickerTarget = { questionId: string } | { all: true };

type Step = 'setup' | 'reading' | 'review' | 'importing' | 'done';

const NEW_ADMINISTRATION = '__new__';

const cropKey = (seat: number, question: number) => `${seat}:${question}`;
const scoreCropKey = (seat: number, questionId: string) =>
  `score:${seat}:${questionId}`;

const rubricCropKey = (
  seat: number,
  questionId: string,
  page: number,
  criterionId: string
) => `rubric:${seat}:${questionId}:${page}:${criterionId}`;

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('Could not read the crop.'));
    reader.onerror = () => reject(new Error('Could not read the crop.'));
    reader.readAsDataURL(blob);
  });

const newScanId = () =>
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID().replace(/-/g, '')
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

const objectUrl = (blob: Blob): string =>
  typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : '';

const revokeAll = (urls: ReadonlyMap<string, string>) => {
  if (typeof URL.revokeObjectURL !== 'function') return;
  for (const url of urls.values()) {
    if (url.startsWith('blob:')) URL.revokeObjectURL(url);
  }
};

type CropMime = 'image/webp' | 'image/png';

interface KeptPageRef {
  seat: number;
  page: number;
  mimeType: CropMime;
}

const keptPagesOf = (
  sheets: readonly AssembledSheet[],
  set: KeptPageSet
): KeptPageSet => {
  const wanted = new Set(
    sheets
      .filter((s) => !s.isBlank)
      .flatMap((s) => s.pagesSeen.map((p) => keptPageKey(s.seat, p)))
  );
  return {
    scanId: set.scanId,
    pages: set.pages.filter((p) => wanted.has(keptPageKey(p.seat, p.page))),
  };
};

const cropMimeOf = (blob: Blob): CropMime =>
  blob.type === 'image/png' ? 'image/png' : 'image/webp';

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

const SCORE_DOUBT_TEXT = {
  multiple: 'More than one bubble',
  unclear: 'Unclear mark',
} as const;

const ROW_REASON_TEXT: Record<RowCheck, string> = {
  ...SCORE_DOUBT_TEXT,
  blank: 'No mark found',
};

const ScoreReviewRow: React.FC<{
  seat: number;
  written: SheetWritten;
  label: string;
  points: number | undefined;
  crop: string | undefined;
  onScore: (score: number | null | 'invalid') => void;
}> = ({ seat, written, label, points, crop, onScore }) => {
  const [draft, setDraft] = useState(
    written.score === undefined ? '' : String(written.score)
  );
  const ungraded =
    !!written.scoreReviewed && written.score === undefined && draft === '';
  const reason =
    draft !== '' && written.scoreReviewed
      ? null
      : written.scoreDoubt === 'over-max'
        ? `More than ${points ?? ''} points`
        : written.scoreDoubt
          ? SCORE_DOUBT_TEXT[written.scoreDoubt]
          : null;
  const valid = (n: number) =>
    Number.isFinite(n) &&
    n >= 0 &&
    (points === undefined || n <= points) &&
    Number.isInteger(n * 2);
  const invalid = draft !== '' && !valid(Number(draft));
  return (
    <li className="rounded-lg bg-slate-50 p-2">
      <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
        <span className="font-semibold text-slate-700">{label}. Score</span>
        {reason && <span className="text-xs text-slate-500">{reason}</span>}
      </p>
      {crop && (
        <img
          src={crop}
          alt={`Question ${label} score as scanned`}
          className="mt-1.5 h-10 max-w-full rounded-sm border border-slate-200 bg-white object-contain object-left"
        />
      )}
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        <span className="flex items-center gap-1.5">
          <input
            type="number"
            {...tourFieldAttr(
              'quiz-import.paper-score',
              'quiz',
              `${seat}-${written.questionId}`
            )}
            aria-label={`Question ${label} score`}
            min={0}
            {...(points !== undefined ? { max: points } : {})}
            step={0.5}
            inputMode="decimal"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              const n = Number(e.target.value);
              onScore(e.target.value === '' ? null : valid(n) ? n : 'invalid');
            }}
            aria-invalid={invalid}
            className={`h-7 w-16 rounded-md border px-2 text-sm text-slate-900 ${
              invalid ? 'border-brand-red-primary' : 'border-slate-300'
            }`}
          />
          {points !== undefined && (
            <span className="text-xs text-slate-500">of {points}</span>
          )}
        </span>
        <button
          type="button"
          {...tourFieldAttr(
            'quiz-import.paper-score-ungraded',
            'quiz',
            `${seat}-${written.questionId}`
          )}
          aria-label={`Question ${label}: ungraded`}
          aria-pressed={ungraded}
          onClick={() => {
            setDraft('');
            onScore(null);
          }}
          className={`h-7 rounded-full border px-2 text-xs font-semibold ${
            ungraded
              ? 'border-slate-900 bg-slate-900 text-white'
              : 'border-slate-300 text-slate-600 hover:bg-slate-100'
          }`}
        >
          Ungraded
        </button>
      </div>
    </li>
  );
};

interface RubricBubbleOption {
  levelId: string;
  points: number;
  label?: string;
}

const RubricReviewRow: React.FC<{
  seat: number;
  questionId: string;
  pick: SheetRubricPick;
  label: string;
  categoryName: string;
  options: RubricBubbleOption[];
  crop: string | undefined;
  onPick: (levelId: string | null) => void;
}> = ({
  seat,
  questionId,
  pick,
  label,
  categoryName,
  options,
  crop,
  onPick,
}) => {
  const field = `${seat}-${questionId}-${pick.criterionId}`;
  const reason =
    !pick.reviewed && pick.doubt ? SCORE_DOUBT_TEXT[pick.doubt] : null;
  return (
    <li className="rounded-lg bg-slate-50 p-2">
      <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
        <span className="font-semibold text-slate-700">
          {label}. {categoryName}
        </span>
        {reason && <span className="text-xs text-slate-500">{reason}</span>}
      </p>
      {crop && (
        <img
          src={crop}
          alt={`Question ${label} ${categoryName} as scanned`}
          className="mt-1.5 max-h-28 max-w-full rounded-sm border border-slate-200 bg-white object-contain object-left"
        />
      )}
      <div className="mt-1.5 flex flex-wrap items-center gap-1">
        {options.map((o) => {
          const on = !!pick.reviewed && pick.levelId === o.levelId;
          return (
            <button
              key={o.levelId}
              type="button"
              {...tourFieldAttr(
                'quiz-import.paper-rubric-level',
                'quiz',
                `${field}-${o.points}`
              )}
              aria-label={`Question ${label} ${categoryName}: ${o.label ?? o.points}`}
              aria-pressed={on}
              title={o.label}
              onClick={() => onPick(o.levelId)}
              className={`h-7 min-w-7 rounded-full border px-1.5 text-xs font-bold ${
                on
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-300 text-slate-700 hover:bg-brand-blue-lighter/40'
              }`}
            >
              {o.points}
            </button>
          );
        })}
        <button
          type="button"
          {...tourFieldAttr('quiz-import.paper-rubric-blank', 'quiz', field)}
          aria-label={`Question ${label} ${categoryName}: blank`}
          aria-pressed={!!pick.reviewed && pick.levelId === null}
          onClick={() => onPick(null)}
          className={`h-7 rounded-full border px-2 text-xs font-semibold ${
            pick.reviewed && pick.levelId === null
              ? 'border-slate-900 bg-slate-900 text-white'
              : 'border-slate-300 text-slate-600 hover:bg-slate-100'
          }`}
        >
          Blank
        </button>
      </div>
    </li>
  );
};

const sheetLabel = (
  sheet: AssembledSheet,
  rosters: readonly ClassRoster[]
): string => {
  if (sheet.kind === 'spare') return `Spare sheet (seat ${sheet.seat})`;
  const found = sheet.student ? findStudent(rosters, sheet.student) : null;
  if (!found) return `Seat ${sheet.seat}`;
  return `${lastFirst(found.student)} · ${found.roster.name}`;
};

export const PaperImportModal: React.FC<PaperImportModalProps> = ({
  quiz,
  uid,
  batches,
  rosters,
  assignments,
  onCreateAssignment,
  lockedAssignmentId,
  onImported,
  onImport,
  onArchiveKeptPages,
  onUploadCrop,
  loadRemoteCrop,
  checkQuota,
  canKeepPages = false,
  driveConnected = true,
  onSaveQuiz,
  onSavePending,
  onPickFromDrive,
  onClose,
  onError,
  rasterize = rasterizeScan,
  readPage = readPaperPage,
  cropWritten = cropWrittenBlob,
  keepPage = keptPageBlob,
  cropStore = indexedDbCropStore,
}) => {
  const [step, setStep] = useState<Step>('setup');
  const [batchId, setBatchId] = useState(batches[0]?.id ?? '');
  const defaultAssignmentId =
    lockedAssignmentId ?? (assignments.length > 0 ? '' : NEW_ADMINISTRATION);
  const [assignmentId, setAssignmentId] = useState(defaultAssignmentId);
  const [progress, setProgress] = useState('');
  const [assembled, setAssembled] = useState<AssembleResult | null>(null);
  const [crops, setCrops] = useState<Map<string, string>>(new Map());
  const [key, setKey] = useState<Record<string, number | null>>({});
  const [keyConfirmed, setKeyConfirmed] = useState(false);
  const [spareAssignments, setSpareAssignments] = useState<
    Record<number, PaperSeatAssignment>
  >({});
  const [targets, setTargets] = useState<Record<string, QuestionTargetTag[]>>(
    () => targetsFromQuiz(quiz)
  );
  const [picker, setPicker] = useState<PickerTarget | null>(null);
  const [picking, setPicking] = useState(false);
  const [discarded, setDiscarded] = useState<Set<string>>(new Set());
  const [result, setResult] = useState<ImportResult | null>(null);
  const [replaceSeats, setReplaceSeats] = useState<Set<number>>(new Set());
  const [lastPayload, setLastPayload] = useState<ImportPaperSheetPayload[]>([]);
  const [importedAssignmentId, setImportedAssignmentId] = useState('');
  const [scanId, setScanId] = useState('');
  const [cropMime, setCropMime] = useState<Map<string, CropMime>>(new Map());
  const [thumbs, setThumbs] = useState<Map<string, string>>(new Map());
  const [uploads, setUploads] = useState<Map<string, CropUploadStatus>>(
    new Map()
  );
  const [quota, setQuota] = useState<PaperImportQuota | null>(null);
  const [skipPage, setSkipPage] = useState<number | null>(null);
  const [keepPages, setKeepPages] = useState(true);
  const [pageScan, setPageScan] = useState<{
    scanId: string;
    pages: KeptPageRef[];
  } | null>(null);
  const [pagesNotKept, setPagesNotKept] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const uploaderRef = useRef<CropUploader | null>(null);
  const thumbsRef = useRef(thumbs);
  useLayoutEffect(() => {
    thumbsRef.current = thumbs;
  });

  useEffect(() => () => revokeAll(thumbsRef.current), []);

  const batch = useMemo(
    () => batches.find((b) => b.id === batchId) ?? null,
    [batches, batchId]
  );
  const rowIds = useMemo(
    () => sheetRowQuestionIds(quiz, batch ?? undefined),
    [quiz, batch]
  );
  const questionIds = useMemo(() => [...new Set(rowIds)], [rowIds]);
  const rowMeta = useMemo(() => {
    const out = new Map<
      number,
      { label: string; letters: string[]; multi: boolean }
    >();
    const sheetChoices = batch?.choiceCount ?? 2;
    for (const map of batch?.pageMaps ?? []) {
      for (const item of mcItemsOf(map)) {
        const count = item.choices ?? sheetChoices;
        out.set(item.sheetRow, {
          label:
            item.group && item.group !== 'all'
              ? `${item.label}.${(item.part ?? 0) + 1}`
              : item.label,
          letters: Array.from({ length: count }, (_, c) =>
            item.across && item.group === 'order'
              ? String(c + 1)
              : CHOICE_LETTERS[c]
          ),
          multi: item.group === 'all',
        });
      }
    }
    return out;
  }, [batch]);
  const metaOf = (row: number) =>
    rowMeta.get(row) ?? {
      label: String(row + 1),
      letters: CHOICE_LETTERS.slice(0, batch?.choiceCount ?? 2),
      multi: false,
    };
  const keyRows = useMemo(
    () =>
      sheetRowInfos(quiz, batch ?? undefined).flatMap((info, row) =>
        info.group ? [] : [{ id: info.questionId, row }]
      ),
    [quiz, batch]
  );
  const isV2 = batch?.layoutVersion === 2;
  const canKeep = canKeepPages && !!uid && !!onUploadCrop;
  const hybrid = assignments.some(
    (a) =>
      a.id === assignmentId &&
      a.writtenOnPaper === true &&
      a.paperBatchId === batchId
  );
  const writtenLabels = useMemo(() => {
    const out = new Map<string, string>();
    for (const map of batch?.pageMaps ?? []) {
      for (const item of map.items) {
        if (item.kind !== 'written') continue;
        out.set(item.questionId, item.label);
        for (const v of batch?.versions ?? []) {
          const swapped = v.swaps[item.questionId];
          if (swapped) out.set(swapped, item.label);
        }
      }
    }
    return out;
  }, [batch]);
  const rubricLabelOf = (page: number, questionId: string): string => {
    const map = batch?.pageMaps?.find((m) => m.page === page);
    const item = map ? rubricItemsOf(map)[0] : undefined;
    return item?.label ?? writtenLabels.get(questionId) ?? '';
  };
  const criterionOf = (questionId: string, criterionId: string) => {
    const question = quiz.questions.find((q) => q.id === questionId);
    return [
      question?.rubricSnapshot,
      question?.modifiedRubricSnapshot,
      question?.modifiedLevel2?.rubricSnapshot,
    ]
      .flatMap((r) => r?.criteria ?? [])
      .find((c) => c.id === criterionId);
  };
  const rubricInfoOf = (
    rubric: SheetRubric,
    criterionId: string
  ): { name: string; options: RubricBubbleOption[] } => {
    const map = batch?.pageMaps?.find((m) => m.page === rubric.page);
    const printed = map
      ? rubricItemsOf(map)
          .flatMap((i) => i.criteria)
          .find((c) => c.criterionId === criterionId)
      : undefined;
    const criterion = criterionOf(rubric.questionId, criterionId);
    const labelOf = (levelId: string) =>
      criterion?.levels.find((l) => l.id === levelId)?.label;
    return {
      name: criterion?.name ?? 'Category',
      options: (printed?.levels ?? []).map((b) => ({
        levelId: b.levelId,
        points: b.points,
        ...(labelOf(b.levelId) ? { label: labelOf(b.levelId) } : {}),
      })),
    };
  };
  const quizSections = useMemo(() => sessionSectionsFor(quiz), [quiz]);
  const pointsOf = useMemo(() => {
    const byId = new Map(quiz.questions.map((q) => [q.id, q.points ?? 1]));
    const slotPoints = (quiz.bankSlots ?? []).map((b) => b.points ?? 1);
    const fallback = slotPoints.length ? Math.min(...slotPoints) : undefined;
    return (questionId: string) => byId.get(questionId) ?? fallback;
  }, [quiz]);
  const importSheets = useMemo(
    () =>
      assembled && batch
        ? skipSheetPage(batch, assembled.sheets, skipPage)
        : [],
    [assembled, batch, skipPage]
  );
  const parkedElsewhere =
    !!lockedAssignmentId &&
    !!batch?.pendingReview?.assignmentId &&
    batch.pendingReview.assignmentId !== lockedAssignmentId;
  const resumable =
    batch?.pendingReview &&
    !parkedElsewhere &&
    !discarded.has(batch.id) &&
    pendingReviewMatches(batch, batch.pendingReview)
      ? batch.pendingReview
      : null;

  const pendingWritten = useMemo((): PaperPendingWritten | null => {
    if (!isV2 || !scanId || !assembled) return null;
    const rubricsPending = assembled.sheets.flatMap((s) =>
      (s.rubrics ?? []).map((r) => ({
        seat: s.seat,
        questionId: r.questionId,
        page: r.page,
        picks: r.picks,
      }))
    );
    return {
      scanId,
      boxes: assembled.sheets.flatMap((s) =>
        (s.written ?? []).map((w) => ({
          seat: s.seat,
          questionId: w.questionId,
          page: w.page,
          state: w.state,
          uploaded:
            uploads.get(writtenCropKey(s.seat, w.questionId)) === 'done',
          ...(cropMime.has(writtenCropKey(s.seat, w.questionId))
            ? { mimeType: cropMime.get(writtenCropKey(s.seat, w.questionId)) }
            : {}),
          ...(w.scoreRow ? { scoreRow: true as const } : {}),
          ...(w.score !== undefined ? { score: w.score } : {}),
          ...(w.scoreDoubt ? { scoreDoubt: w.scoreDoubt } : {}),
          ...(w.scoreReviewed ? { scoreReviewed: true as const } : {}),
        }))
      ),
      ...(rubricsPending.length ? { rubrics: rubricsPending } : {}),
    };
  }, [isV2, scanId, assembled, uploads, cropMime]);

  useEffect(() => {
    if (step !== 'review' || !assembled || !onSavePending || !batchId) return;
    if (parkedElsewhere) return;
    const timer = window.setTimeout(() => {
      const review = toPendingReview(
        {
          assembled,
          assignmentId: assignmentId === NEW_ADMINISTRATION ? '' : assignmentId,
          key,
          keyConfirmed,
          spareAssignments,
          targets,
        },
        Date.now()
      );
      void onSavePending(
        batchId,
        pendingWritten ? { ...review, written: pendingWritten } : review
      ).catch(() => undefined);
    }, SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [
    step,
    assembled,
    assignmentId,
    key,
    keyConfirmed,
    spareAssignments,
    targets,
    pendingWritten,
    onSavePending,
    batchId,
    parkedElsewhere,
  ]);

  const refreshQuota = async (forBatch: PaperBatch) => {
    setQuota(null);
    if (forBatch.layoutVersion !== 2 || !checkQuota) return;
    try {
      setQuota(await checkQuota());
    } catch {
      setQuota(null);
    }
  };

  const startUploader = (): CropUploader => {
    setUploads(new Map());
    const upload =
      onUploadCrop && uid
        ? onUploadCrop
        : () => Promise.reject(new Error('Sign in to upload handwriting.'));
    const uploader: CropUploader = createCropUploader(upload, (k, status) => {
      if (uploaderRef.current !== uploader) return;
      setUploads((prev) => new Map(prev).set(k, status));
    });
    uploaderRef.current = uploader;
    return uploader;
  };

  const beginPages = (
    uploader: CropUploader,
    set: KeptPageSet,
    resumed: boolean
  ) => {
    if (!uid) return;
    for (const p of set.pages) {
      uploader.enqueue({
        key: keptPageKey(p.seat, p.page),
        path: paperPageStoragePath(uid, set.scanId, p.seat, p.page),
        blob: p.blob,
        mayExist: resumed,
      });
    }
    setPageScan({
      scanId: set.scanId,
      pages: set.pages.map((p) => ({
        seat: p.seat,
        page: p.page,
        mimeType: cropMimeOf(p.blob),
      })),
    });
  };

  const beginWritten = (
    next: AssembleResult,
    blobs: Map<string, Blob>,
    nextScanId: string,
    uploaded: ReadonlySet<string>,
    mimes: ReadonlyMap<string, CropMime>,
    resumed: boolean
  ): CropUploader => {
    revokeAll(thumbsRef.current);
    setThumbs(new Map([...blobs].map(([k, blob]) => [k, objectUrl(blob)])));
    const nextMime = new Map(mimes);
    for (const [k, blob] of blobs) nextMime.set(k, cropMimeOf(blob));
    setCropMime(nextMime);
    setScanId(nextScanId);
    const uploader = startUploader();
    for (const sheet of next.sheets) {
      if (sheet.isBlank) continue;
      for (const w of sheet.written ?? []) {
        const k = writtenCropKey(sheet.seat, w.questionId);
        const blob = blobs.get(k);
        if (uploaded.has(k)) uploader.markDone(k);
        else if (blob && uid) {
          uploader.enqueue({
            key: k,
            path: paperCropStoragePath(
              uid,
              nextScanId,
              sheet.seat,
              w.questionId
            ),
            blob,
            mayExist: resumed,
          });
        }
      }
    }
    return uploader;
  };

  const loadRemoteThumbs = async (
    owner: CropUploader,
    forScanId: string,
    boxes: PaperPendingWritten['boxes'],
    local: ReadonlyMap<string, Blob>
  ) => {
    if (!loadRemoteCrop || !uid) return;
    const wanted = boxes.filter(
      (b) => b.uploaded && !local.has(writtenCropKey(b.seat, b.questionId))
    );
    for (let i = 0; i < wanted.length; i += 6) {
      const part = await Promise.all(
        wanted.slice(i, i + 6).map(async (b) => {
          const url = await loadRemoteCrop(
            paperCropStoragePath(uid, forScanId, b.seat, b.questionId)
          ).catch(() => null);
          return [writtenCropKey(b.seat, b.questionId), url] as const;
        })
      );
      if (uploaderRef.current !== owner) return;
      setThumbs((prev) => {
        const next = new Map(prev);
        for (const [k, url] of part) if (url) next.set(k, url);
        return next;
      });
    }
  };

  const handleResume = async () => {
    if (!resumable || !batch) return;
    const state = fromPendingReview(resumable);
    const pw = batch.layoutVersion === 2 ? resumable.written : undefined;
    let restored = state.assembled;
    let owner: CropUploader | null = null;
    setPageScan(null);
    if (pw) {
      const rubricsFor = (seat: number): { rubrics?: SheetRubric[] } => {
        const own = (pw.rubrics ?? []).filter((r) => r.seat === seat);
        return own.length
          ? {
              rubrics: own.map((r) => ({
                questionId: r.questionId,
                label: rubricLabelOf(r.page, r.questionId),
                page: r.page,
                scanIndex: -1,
                picks: r.picks,
              })),
            }
          : {};
      };
      restored = {
        ...restored,
        sheets: restored.sheets.map((s) => ({
          ...s,
          written: pw.boxes
            .filter((b) => b.seat === s.seat)
            .map((b) =>
              recheckScore(
                {
                  questionId: b.questionId,
                  label: writtenLabels.get(b.questionId) ?? '',
                  page: b.page,
                  state: b.state,
                  inkMm2: 0,
                  scanIndex: -1,
                  ...(b.scoreRow ? { scoreRow: true as const } : {}),
                  ...(b.score !== undefined ? { score: b.score } : {}),
                  ...(b.scoreDoubt ? { scoreDoubt: b.scoreDoubt } : {}),
                  ...(b.scoreReviewed ? { scoreReviewed: true as const } : {}),
                },
                printedScoreTotal(batch, b.seat, b.questionId) ??
                  pointsOf(b.questionId)
              )
            ),
          ...rubricsFor(s.seat),
        })),
      };
      const local = await cropStore.loadWritten(batch.id);
      const blobs = new Map<string, Blob>();
      if (local?.scanId === pw.scanId) {
        for (const c of local.crops) {
          if (c.blob) blobs.set(writtenCropKey(c.seat, c.questionId), c.blob);
        }
      }
      const uploaded = new Set(
        pw.boxes
          .filter((b) => b.uploaded)
          .map((b) => writtenCropKey(b.seat, b.questionId))
      );
      const mimes = new Map(
        pw.boxes.flatMap((b) =>
          b.mimeType
            ? [[writtenCropKey(b.seat, b.questionId), b.mimeType] as const]
            : []
        )
      );
      owner = beginWritten(restored, blobs, pw.scanId, uploaded, mimes, true);
      void loadRemoteThumbs(owner, pw.scanId, pw.boxes, blobs);
    }
    if (canKeep) {
      const set = await cropStore.loadPages(batch.id);
      if (set && (!pw || set.scanId === pw.scanId)) {
        beginPages(
          owner ?? startUploader(),
          keptPagesOf(restored.sheets, set),
          true
        );
      }
    }
    void refreshQuota(batch);
    setAssembled(restored);
    setAssignmentId(
      lockedAssignmentId ?? (state.assignmentId || NEW_ADMINISTRATION)
    );
    setKey(state.key);
    setKeyConfirmed(state.keyConfirmed);
    setSpareAssignments(state.spareAssignments);
    setTargets(state.targets);
    setSkipPage(null);
    setCrops(await cropStore.load(batch.id));
    setStep('review');
  };

  const discardPending = async () => {
    if (!batch) return;
    setDiscarded((prev) => new Set(prev).add(batch.id));
    await Promise.all([
      onSavePending?.(batch.id, null).catch(() => undefined),
      cropStore.clear(batch.id),
    ]);
  };

  const readFile = async (file: File) => {
    if (!batch) return;
    setStep('reading');
    const pages: ScannedPage[] = [];
    const nextCrops = new Map<string, string>();
    const blobs = new Map<string, Blob>();
    const grid = paperGridOf(batch);
    const byMap = batch.layoutVersion === 2;
    const keep = canKeep && keepPages;
    const tag = paperBatchTag(batch.id);
    const multiPage = new Set(
      (batch.pageMaps ?? []).flatMap((m) =>
        m.items.flatMap((i) =>
          i.kind === 'written' && i.continued ? [i.questionId] : []
        )
      )
    );
    const printedBoxes = new Map<
      string,
      { page: number; boxMm: PaperRectMm }[]
    >();
    for (const m of batch.pageMaps ?? []) {
      for (const i of m.items) {
        if (i.kind !== 'written' || !multiPage.has(i.questionId)) continue;
        printedBoxes.set(i.questionId, [
          ...(printedBoxes.get(i.questionId) ?? []),
          { page: m.page, boxMm: i.boxMm },
        ]);
      }
    }
    const pieceIds = new Map<string, string>();
    const pieces = new Map<string, Map<number, GrayCrop>>();
    const kept = new Map<string, Promise<KeptPage | null>>();
    const encoding: Promise<unknown>[] = [];
    setPageScan(null);
    try {
      let scanIndex = 0;
      for await (const page of rasterize(file)) {
        setProgress(`Reading page ${page.pageNumber}…`);
        const read = readPage(page.page, {
          questionCount: batch.questionCount,
          choiceCount: batch.choiceCount,
          columnsPerPage: grid,
          ...(byMap && batch.pageMaps ? { pageMaps: batch.pageMaps } : {}),
        });
        if (read.status === 'ok') {
          for (const row of read.rows) {
            if (row.doubt || (row.choice === null && !row.marked?.length)) {
              nextCrops.set(
                cropKey(read.marker.seat, sheetRowOf(read, row, grid)),
                page.crop(row.crop)
              );
            }
          }
          for (const box of read.written) {
            if (!box.score) continue;
            const id = seatQuestionId(batch, read.marker.seat, box.questionId);
            const points =
              printedScoreTotal(batch, read.marker.seat, id) ?? pointsOf(id);
            const value = box.score.value;
            if (
              box.score.doubt ||
              (value !== null && points !== undefined && value > points)
            ) {
              nextCrops.set(
                scoreCropKey(read.marker.seat, id),
                page.crop(box.score.crop)
              );
            }
          }
          if (
            read.marker.batchTag === tag &&
            !isPaperKeySeat(batch, read.marker.seat)
          ) {
            for (const r of read.rubrics ?? []) {
              const id = seatQuestionId(batch, read.marker.seat, r.questionId);
              for (const c of r.criteria) {
                if (!c.doubt) continue;
                const k = rubricCropKey(
                  read.marker.seat,
                  id,
                  r.page,
                  c.criterionId
                );
                const url = await cropWritten(page.page, read.mmToPx, c.rowMm)
                  .then(blobToDataUrl)
                  .catch(() => null);
                if (url) nextCrops.set(k, url);
              }
            }
          }
          if (byMap && !isPaperKeySeat(batch, read.marker.seat)) {
            for (const box of read.written) {
              if (multiPage.has(box.questionId)) {
                const k = writtenCropKey(read.marker.seat, box.questionId);
                pieceIds.set(k, box.questionId);
                const byPage = pieces.get(k) ?? new Map<number, GrayCrop>();
                try {
                  byPage.set(
                    read.marker.page,
                    cropWrittenBox(page.page, read.mmToPx, box.boxMm)
                  );
                } catch {
                  byPage.delete(read.marker.page);
                }
                pieces.set(k, byPage);
                continue;
              }
              const blob = await cropWritten(
                page.page,
                read.mmToPx,
                box.boxMm
              ).catch(() => null);
              const k = writtenCropKey(read.marker.seat, box.questionId);
              if (blob) blobs.set(k, blob);
              else blobs.delete(k);
            }
          }
          const { marker } = read;
          if (
            keep &&
            marker.batchTag === tag &&
            !marker.isKeySheet &&
            !isPaperKeySeat(batch, marker.seat)
          ) {
            if (encoding.length >= KEEP_ENCODES_IN_FLIGHT) {
              await encoding.shift();
            }
            const job = keepPage(
              page.page,
              read.mmToPx,
              undefined,
              read.orientation
            ).then(
              (blob): KeptPage => ({
                seat: marker.seat,
                page: marker.page,
                blob,
              }),
              () => null
            );
            kept.set(keptPageKey(marker.seat, marker.page), job);
            encoding.push(job);
          }
        }
        pages.push({ scanIndex, read });
        scanIndex += 1;
      }
      await Promise.all(
        [...pieces].map(async ([k, byPage]) => {
          const boxes = printedBoxes.get(pieceIds.get(k) ?? '') ?? [];
          const ordered = boxes.map(
            (b) => byPage.get(b.page) ?? blankWrittenCrop(b.boxMm)
          );
          const blob =
            ordered.length > 0
              ? await encodeWrittenCrop(stackGrayCrops(ordered)).catch(
                  () => null
                )
              : null;
          if (blob) blobs.set(k, blob);
          else blobs.delete(k);
        })
      );
      const keptPages = (await Promise.all(kept.values())).filter(
        (p): p is KeptPage => p !== null
      );
      const next = assemblePaperScan(batch, pages, { pointsOf });
      setAssembled(next);
      setCrops(nextCrops);
      setKey(next.keySheet ? keySheetChoices(next.keySheet, quiz, batch) : {});
      setKeyConfirmed(false);
      setSpareAssignments({});
      setSkipPage(null);
      void cropStore.save(batch.id, nextCrops);
      const nextScanId = byMap || keep ? newScanId() : '';
      let owner: CropUploader | null = null;
      if (byMap) {
        const written: WrittenCrop[] = next.sheets.flatMap((s) =>
          (s.written ?? []).map((w) => ({
            seat: s.seat,
            questionId: w.questionId,
            page: w.page,
            state: w.state,
            blob: blobs.get(writtenCropKey(s.seat, w.questionId)) ?? null,
          }))
        );
        void cropStore.saveWritten(batch.id, {
          scanId: nextScanId,
          crops: written,
        });
        owner = beginWritten(
          next,
          blobs,
          nextScanId,
          new Set(),
          new Map(),
          false
        );
      }
      if (keep) {
        const set = keptPagesOf(next.sheets, {
          scanId: nextScanId,
          pages: keptPages,
        });
        void cropStore.savePages(batch.id, set);
        beginPages(owner ?? startUploader(), set, false);
      } else if (canKeep) {
        void cropStore.savePages(batch.id, null);
      }
      void refreshQuota(batch);
      setProgress('');
      setStep('review');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not read the scan.');
      setStep('setup');
    }
  };

  const pickFromDrive = async () => {
    if (!onPickFromDrive) return;
    setPicking(true);
    try {
      const file = await onPickFromDrive();
      if (file) await readFile(file);
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Could not open the Drive file.'
      );
    } finally {
      setPicking(false);
    }
  };

  const setMarked = (
    seat: number,
    question: number,
    toggle: number | null,
    done = false
  ) => {
    setAssembled((prev) => {
      if (!prev) return prev;
      const patch = (s: AssembledSheet): AssembledSheet =>
        s.seat !== seat
          ? s
          : {
              ...s,
              answers: s.answers.map((a) => {
                if (a.question !== question) return a;
                const was = a.marked ?? [];
                const marked =
                  toggle === null
                    ? was
                    : was.includes(toggle)
                      ? was.filter((c) => c !== toggle)
                      : [...was, toggle].sort((x, y) => x - y);
                return {
                  question: a.question,
                  choice: null,
                  marked,
                  ...(a.doubt && !done ? { doubt: a.doubt } : {}),
                  reviewed: done,
                  reason: reasonOf(a),
                  fills: a.fills,
                  crop: a.crop,
                  scanIndex: a.scanIndex,
                };
              }),
            };
      return { ...prev, sheets: prev.sheets.map(patch) };
    });
  };

  const setScore = (
    seat: number,
    questionId: string,
    score: number | null | 'invalid'
  ) => {
    setAssembled((prev) => {
      if (!prev) return prev;
      const patch = (s: AssembledSheet): AssembledSheet =>
        s.seat !== seat
          ? s
          : {
              ...s,
              written: s.written?.map((w) => {
                if (w.questionId !== questionId) return w;
                const { score: _was, scoreDoubt: _doubt, ...rest } = w;
                return {
                  ...rest,
                  ...(typeof score === 'number' ? { score } : {}),
                  ...(score === 'invalid'
                    ? { scoreDoubt: 'over-max' as const }
                    : {}),
                  scoreReviewed: true,
                };
              }),
            };
      return { ...prev, sheets: prev.sheets.map(patch) };
    });
  };

  const setRubricLevel = (
    seat: number,
    questionId: string,
    page: number,
    criterionId: string,
    levelId: string | null
  ) => {
    setAssembled((prev) => {
      if (!prev) return prev;
      const patch = (s: AssembledSheet): AssembledSheet =>
        s.seat !== seat
          ? s
          : {
              ...s,
              rubrics: s.rubrics?.map((r) =>
                r.questionId !== questionId || r.page !== page
                  ? r
                  : {
                      ...r,
                      picks: r.picks.map((p) =>
                        p.criterionId !== criterionId
                          ? p
                          : { criterionId, levelId, reviewed: true as const }
                      ),
                    }
              ),
            };
      return { ...prev, sheets: prev.sheets.map(patch) };
    });
  };

  const markRestBlank = (seat: number, questions: readonly number[]) => {
    const waiting = new Set(questions);
    setAssembled((prev) => {
      if (!prev) return prev;
      const patch = (s: AssembledSheet): AssembledSheet =>
        s.seat !== seat
          ? s
          : {
              ...s,
              answers: s.answers.map((a) =>
                waiting.has(a.question)
                  ? {
                      question: a.question,
                      choice: null,
                      reviewed: true,
                      reason: reasonOf(a),
                      fills: a.fills,
                      crop: a.crop,
                      scanIndex: a.scanIndex,
                    }
                  : a
              ),
            };
      return { ...prev, sheets: prev.sheets.map(patch) };
    });
  };

  const setAnswer = (seat: number, question: number, choice: number | null) => {
    setAssembled((prev) => {
      if (!prev) return prev;
      const patch = (s: AssembledSheet): AssembledSheet =>
        s.seat !== seat
          ? s
          : {
              ...s,
              answers: s.answers.map((a) =>
                a.question === question
                  ? {
                      question: a.question,
                      choice,
                      reviewed: true,
                      reason: reasonOf(a),
                      fills: a.fills,
                      crop: a.crop,
                      scanIndex: a.scanIndex,
                    }
                  : a
              ),
            };
      return { ...prev, sheets: prev.sheets.map(patch) };
    });
  };

  const needsKey = !hybrid && !!batch?.keySheetSeat && !batch?.choiceOrder;
  const keySheet = hybrid ? null : (assembled?.keySheet ?? null);
  const keyMissing = needsKey && !keySheet;
  const keyIncomplete =
    !!keySheet &&
    keyRows.some(({ id }) => key[id] === null || key[id] === undefined);
  const canImport =
    step === 'review' &&
    !!assembled &&
    !keyMissing &&
    (!keySheet || (keyConfirmed && !keyIncomplete));

  const runImport = async (
    sheets: ImportPaperSheetPayload[],
    targetAssignmentId: string
  ): Promise<ImportResult> => {
    const extra: PaperImportRequestExtra = batch
      ? paperImportRequestFields(batch, scanId)
      : {};
    const keptScanId = pageScan?.scanId ?? '';
    const written: number[] = [];
    const collisions: ImportPaperCollision[] = [];
    const parts: ImportResult[] = [];
    let jobsCreated = 0;
    let pagesQueued = 0;
    let pagesOverQuota = 0;
    for (let i = 0; i < sheets.length; i += IMPORT_CHUNK) {
      const chunk = sheets.slice(i, i + IMPORT_CHUNK);
      const pages = keptPagesFor(chunk).filter(
        (p) =>
          uploaderRef.current?.status(keptPageKey(p.seat, p.page)) === 'done'
      );
      const seen = new Map(importSheets.map((s) => [s.seat, s.pagesSeen]));
      const coveredPages = Object.fromEntries(
        chunk.map((s) => [s.seat, pageScan ? (seen.get(s.seat) ?? []) : []])
      );
      const part = await onImport(
        batchId,
        targetAssignmentId,
        chunk,
        pageScan
          ? { ...extra, pages, coveredPages, scanId: keptScanId }
          : canKeepPages
            ? { ...extra, coveredPages }
            : extra
      );
      written.push(...part.written);
      collisions.push(...part.collisions);
      parts.push(part);
      jobsCreated += part.jobsCreated ?? 0;
      pagesQueued += part.pagesQueued ?? 0;
      pagesOverQuota += part.pagesOverQuota ?? 0;
    }
    return {
      written,
      collisions,
      ...keptListsOf(...parts),
      jobsCreated,
      pagesQueued,
      pagesOverQuota,
    };
  };

  const keptPagesFor = (
    sheets: readonly ImportPaperSheetPayload[]
  ): PaperKeptPagePayload[] => {
    if (!pageScan || !uid) return [];
    const seen = new Map(importSheets.map((s) => [s.seat, s.pagesSeen]));
    const seats = new Set(sheets.map((s) => s.seat));
    return pageScan.pages
      .filter((p) => seats.has(p.seat) && !!seen.get(p.seat)?.includes(p.page))
      .map((p) => ({
        seat: p.seat,
        page: p.page,
        storagePath: paperPageStoragePath(uid, pageScan.scanId, p.seat, p.page),
        ...(p.mimeType === 'image/png' ? { mimeType: p.mimeType } : {}),
      }));
  };

  const buildPayload = (b: PaperBatch, sheets: readonly AssembledSheet[]) => {
    const built = buildImportPayload({
      batch: b,
      quiz,
      rosters,
      sheets,
      spareAssignments,
      ...(b.layoutVersion === 2 && uid && scanId
        ? { scan: { uid, scanId } }
        : {}),
    });
    return {
      ...built,
      payload: built.payload.map((sheet) =>
        sheet.written
          ? {
              ...sheet,
              written: sheet.written.map((w) => ({
                ...w,
                mimeType:
                  cropMime.get(writtenCropKey(sheet.seat, w.questionId)) ??
                  'image/webp',
              })),
            }
          : sheet
      ),
    };
  };

  const unuploaded = (payload: readonly ImportPaperSheetPayload[]) =>
    payload.flatMap((sheet) =>
      (sheet.written ?? []).filter(
        (w) =>
          uploaderRef.current?.status(
            writtenCropKey(sheet.seat, w.questionId)
          ) !== 'done'
      )
    ).length;

  const applyTags = (tags: QuestionTargetTag[], mode: 'add' | 'replace') => {
    if (!picker) return;
    const ids = 'all' in picker ? questionIds : [picker.questionId];
    setTargets((prev) => {
      const next = { ...prev };
      for (const id of ids) {
        const own = prev[id] ?? [];
        const merged =
          mode === 'replace'
            ? tags
            : [...own, ...tags.filter((t) => !own.some((p) => p.id === t.id))];
        if (merged.length > 0) next[id] = merged;
        else delete next[id];
      }
      return next;
    });
    setPicker(null);
  };

  const removeTag = (questionId: string, tagId: string) =>
    setTargets((prev) => {
      const rest = (prev[questionId] ?? []).filter((t) => t.id !== tagId);
      const next = { ...prev };
      if (rest.length > 0) next[questionId] = rest;
      else delete next[questionId];
      return next;
    });

  const handleImport = async () => {
    if (!batch || !assembled) return;
    setProgress('');
    setStep('importing');
    try {
      const { payload } = buildPayload(batch, importSheets);
      const keeping = (pageScan?.pages.length ?? 0) > 0;
      if (isV2) {
        setProgress(
          keeping
            ? 'Uploading handwriting and page copies…'
            : 'Uploading handwriting…'
        );
        await uploaderRef.current?.whenIdle();
        const missing = unuploaded(payload);
        if (missing > 0) {
          throw new Error(
            `${plural(missing, 'handwriting crop')} did not upload. Retry before importing.`
          );
        }
      } else if (keeping) {
        setProgress('Uploading page copies…');
        await uploaderRef.current?.whenIdle();
      }
      setPagesNotKept(
        keptPagesFor(payload).filter(
          (p) =>
            uploaderRef.current?.status(keptPageKey(p.seat, p.page)) !== 'done'
        ).length
      );
      setProgress('');
      const now = Date.now();
      let nextQuiz = quiz;
      if (keySheet) nextQuiz = applyKeyToQuiz(quiz, batch, key, now);
      nextQuiz = applyTargetsToQuiz(nextQuiz, targets, now);
      if (nextQuiz !== quiz) await onSaveQuiz(nextQuiz);
      const target =
        assignmentId === NEW_ADMINISTRATION && onCreateAssignment
          ? await onCreateAssignment(batchId)
          : assignmentId;
      setImportedAssignmentId(target);
      setLastPayload(payload);
      setResult(await runImport(payload, target));
      if (pageScan && keeping) {
        onArchiveKeptPages?.(pageScan.scanId).catch(() => undefined);
      }
      onImported?.(target);
      await discardPending();
      setStep('done');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Import failed.');
      setStep('review');
    }
  };

  const handleReplace = async () => {
    if (!result || replaceSeats.size === 0) return;
    setProgress('');
    setStep('importing');
    try {
      const retry = lastPayload
        .filter((s) => replaceSeats.has(s.seat))
        .map((s) => ({ ...s, replaceExisting: true }));
      const part = await runImport(retry, importedAssignmentId);
      setResult({
        written: [...result.written, ...part.written],
        collisions: result.collisions.filter((c) => !replaceSeats.has(c.seat)),
        ...keptListsOf(result, part),
        jobsCreated: (result.jobsCreated ?? 0) + (part.jobsCreated ?? 0),
        pagesQueued: (result.pagesQueued ?? 0) + (part.pagesQueued ?? 0),
        pagesOverQuota:
          (result.pagesOverQuota ?? 0) + (part.pagesOverQuota ?? 0),
      });
      setReplaceSeats(new Set());
      setStep('done');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Import failed.');
      setStep('done');
    }
  };

  const summary = useMemo(() => {
    if (!assembled || !batch) return null;
    const { payload, skipped } = buildImportPayload({
      batch,
      quiz,
      rosters,
      sheets: importSheets,
      spareAssignments,
      ...(isV2 && uid && scanId ? { scan: { uid, scanId } } : {}),
    });
    const writtenKeys = payload.flatMap((s) =>
      (s.written ?? []).map((w) => writtenCropKey(s.seat, w.questionId))
    );
    const imageBoxes = new Set(
      (batch.pageMaps ?? []).flatMap((m) =>
        m.items.flatMap((i) =>
          i.kind === 'written' && i.style === 'image' ? [i.questionId] : []
        )
      )
    );
    const inkPages = new Set(
      payload.flatMap((s) =>
        (s.written ?? [])
          .filter((w) => w.state === 'ink' && !imageBoxes.has(w.questionId))
          .map((w) => `${s.seat}:${w.page}`)
      )
    ).size;
    return {
      writtenKeys,
      inkPages,
      ready: payload.length,
      blank: skipped.filter((s) => s.reason === 'blank').length,
      unassigned: skipped.filter((s) => s.reason === 'unassigned-spare').length,
      missingStudent: skipped.filter((s) => s.reason === 'student-not-found')
        .length,
      doubtful: rowsToCheckCount(
        importSheets,
        (s) => s.kind === 'student' || !!spareAssignments[s.seat],
        rowIds,
        quizSections
      ),
      doubtfulScores: importSheets.reduce(
        (n, s) => n + (s.written ?? []).filter(hasScoreDoubt).length,
        0
      ),
      doubtfulRubrics: importSheets.reduce(
        (n, s) =>
          n +
          (s.rubrics ?? []).reduce(
            (m, r) => m + r.picks.filter(hasRubricDoubt).length,
            0
          ),
        0
      ),
    };
  }, [
    assembled,
    importSheets,
    batch,
    quiz,
    rosters,
    spareAssignments,
    rowIds,
    quizSections,
    isV2,
    uid,
    scanId,
  ]);

  const header = (
    <div className="flex items-start justify-between gap-3 px-5 py-3.5 bg-emerald-700 text-white rounded-t-2xl">
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white">
          <ScanLine className="h-5 w-5" />
        </div>
        <div>
          <h2 className="text-base font-bold text-white">Import responses</h2>
          <p className="mt-0.5 max-w-[24rem] truncate text-xs text-white/80">
            {quiz.title || 'Untitled paper test'}
          </p>
        </div>
      </div>
      <IconButton
        icon={<X className="h-5 w-5" />}
        label="Close"
        variant="on-dark"
        size="xs"
        shape="square"
        className="shrink-0"
        {...tourTypeAttr('quiz-import.paper-close', 'quiz')}
        onClick={onClose}
      />
    </div>
  );

  const renderSetup = () => (
    <div className="space-y-4 px-5 pb-5 pt-4">
      {batches.length === 0 ? (
        <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
          Print response sheets before importing a scan.
        </p>
      ) : (
        <>
          {(!lockedAssignmentId || batches.length > 1) && (
            <>
              <label className="block">
                <SectionLabel
                  as="span"
                  size="xs"
                  tracking="wider"
                  block={false}
                >
                  Printed batch
                </SectionLabel>
                <Select
                  anchor={tourTypeAttr('quiz-import.paper-batch', 'quiz')}
                  value={batchId}
                  onChange={(value) => setBatchId(value)}
                  className="mt-1"
                >
                  {batches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.printedGroup
                        ? `${printedGroupLabel(b.printedGroup.number, undefined, false, b.printedGroup.single, b.printedGroup.blank, b.printedGroup.copies)} · `
                        : ''}
                      {formatMonthDayYear(b.createdAt)} ·{' '}
                      {countOf(
                        Object.keys(b.seats).length + b.spareSeats.length,
                        'sheet'
                      )}{' '}
                      · {countOf(b.questionCount, 'question')}
                      {b.printedByName
                        ? ` · printed by ${b.printedByName}`
                        : ''}
                    </option>
                  ))}
                </Select>
                {batch?.printedByName && (
                  <span className="mt-1 block text-xs text-slate-500">
                    {batch.printedByName} printed this stack for you from your
                    PLC.
                  </span>
                )}
              </label>
              {!lockedAssignmentId && (
                <label className="block">
                  <SectionLabel
                    as="span"
                    size="xs"
                    tracking="wider"
                    block={false}
                  >
                    Administration
                  </SectionLabel>
                  <Select
                    anchor={tourTypeAttr(
                      'quiz-import.paper-assignment',
                      'quiz'
                    )}
                    value={assignmentId}
                    onChange={(value) => setAssignmentId(value)}
                    className="mt-1"
                  >
                    {!assignmentId && (
                      <option value="" disabled>
                        Select an administration
                      </option>
                    )}
                    <option value={NEW_ADMINISTRATION}>
                      New paper administration
                    </option>
                    {assignments.map((a) => (
                      <option key={a.id} value={a.id}>
                        {formatMonthDayYear(a.createdAt)} ·{' '}
                        {a.className?.trim() ? a.className : a.code}
                      </option>
                    ))}
                  </Select>
                  <span className="mt-1 block text-xs text-slate-500">
                    Select the original administration to add make-ups.
                  </span>
                </label>
              )}
            </>
          )}
          {resumable && (
            <section className="rounded-xl border border-brand-blue-primary/30 bg-brand-blue-lighter/20 p-3">
              <p className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <History className="h-4 w-4 text-brand-blue-primary" />A review
                from {formatMonthDayYear(resumable.savedAt)} is waiting
              </p>
              <p className="mt-0.5 text-xs text-slate-600">
                {resumable.sheets.length} sheet
                {resumable.sheets.length === 1 ? ' was' : 's were'} read but not
                imported.
              </p>
              <div className="mt-2 flex gap-2">
                <Button
                  type="button"
                  {...tourTypeAttr('quiz-import.paper-resume', 'quiz')}
                  onClick={() => void handleResume()}
                  textCase="sentence"
                >
                  Resume review
                </Button>
                <Button
                  type="button"
                  {...tourTypeAttr('quiz-import.paper-discard', 'quiz')}
                  onClick={() => void discardPending()}
                  variant="quiet"
                  textCase="sentence"
                >
                  Discard it
                </Button>
              </div>
            </section>
          )}
          {canKeep && (
            <SettingsRow
              labelClassName="text-sm text-slate-700"
              label="Keep a copy of each student's pages"
              hint={
                driveConnected
                  ? 'Saved to your Google Drive.'
                  : 'Kept for 60 days. Connect Google Drive to keep them longer.'
              }
              toggle={{
                checked: keepPages,
                onChange: setKeepPages,
                anchor: tourTypeAttr('quiz-import.paper-keep-pages', 'quiz'),
              }}
            />
          )}
          {/* no-tour-anchor: hidden file input opened by its visible upload button */}
          <input
            ref={fileRef}
            type="file"
            accept="application/pdf,image/*"
            aria-label="Scan file"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void readFile(file);
            }}
          />
          <button
            type="button"
            {...tourTypeAttr('quiz-import.paper-upload', 'quiz')}
            onClick={() => fileRef.current?.click()}
            disabled={!batch || !assignmentId}
            className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-300 px-4 py-6 text-sm font-semibold text-slate-600 transition-colors hover:border-brand-blue-primary hover:text-brand-blue-primary disabled:opacity-50"
          >
            <FileUp className="h-5 w-5" />
            Choose the scanned PDF or image
          </button>
          {onPickFromDrive && (
            <button
              type="button"
              {...tourTypeAttr('quiz-import.paper-drive', 'quiz')}
              onClick={() => void pickFromDrive()}
              disabled={!batch || !assignmentId || picking}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 transition-colors hover:border-brand-blue-primary hover:text-brand-blue-primary disabled:opacity-50"
            >
              {picking ? (
                <Spinner size="sm" />
              ) : (
                <CloudDownload className="h-4 w-4" />
              )}
              Pick the scan from Google Drive
            </button>
          )}
          <p className="text-xs text-slate-500">
            {canKeep && keepPages
              ? 'Pages can be in any order or upside down.'
              : 'Pages can be in any order or upside down. The file never leaves this computer.'}
          </p>
        </>
      )}
    </div>
  );

  const renderKey = () => {
    if (!assembled || !batch) return null;
    if (keyMissing) {
      return (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle className="mr-1 inline h-4 w-4" />
          The ANSWER KEY sheet was not in this scan. Scan it before importing.
        </div>
      );
    }
    if (!keySheet) return null;
    return (
      <section className="rounded-xl border border-slate-200 p-3">
        <p className="text-sm font-bold text-slate-900">Answer key</p>
        <p className="mt-0.5 text-xs text-slate-500">
          Check every row, because this key grades the whole stack.
        </p>
        <ol className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
          {keyRows.map(({ id, row }) => (
            <li key={id} className="flex items-center gap-2 text-sm">
              <span className="w-6 text-right text-slate-500">
                {metaOf(row).label}.
              </span>
              <Select
                anchor={tourFieldAttr(
                  'quiz-import.paper-key-select',
                  'quiz',
                  id
                )}
                aria-label={`Key for question ${metaOf(row).label}`}
                value={String(key[id] ?? '')}
                onChange={(value) => {
                  const v = value;
                  setKey((k) => ({ ...k, [id]: v === '' ? null : Number(v) }));
                  setKeyConfirmed(false);
                }}
                size="xs"
                className="w-auto"
              >
                <option value="">—</option>
                {CHOICE_LETTERS.slice(0, batch.choiceCount).map((letter, c) => (
                  <option key={letter} value={c}>
                    {letter}
                  </option>
                ))}
              </Select>
            </li>
          ))}
        </ol>
        <label className="mt-3 flex items-center gap-2 text-sm font-semibold text-slate-800">
          <Checkbox
            anchor={tourTypeAttr('quiz-import.paper-key-confirm', 'quiz')}
            checked={keyConfirmed}
            disabled={keyIncomplete}
            onChange={(checked) => setKeyConfirmed(checked)}
          />
          {keyIncomplete
            ? 'Fill in every row to confirm the key'
            : 'This key is correct'}
        </label>
      </section>
    );
  };

  const renderTargets = () => (
    <section className="rounded-xl border border-slate-200 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-bold text-slate-900">Learning targets</p>
        <button
          type="button"
          {...tourTypeAttr('quiz-import.paper-tag-all', 'quiz')}
          onClick={() => setPicker({ all: true })}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Tag className="h-3.5 w-3.5" />
          Tag all questions
        </button>
      </div>
      <ol className="mt-2 space-y-1">
        {questionIds.map((id, i) => (
          <li key={id} className="flex items-center gap-2 text-sm">
            <span className="w-6 shrink-0 text-right text-slate-500">
              {i + 1}.
            </span>
            <span className="min-w-0 flex-1">
              {targets[id]?.length ? (
                <TargetChips
                  targets={targets[id]}
                  compact
                  onRemove={(tagId) => removeTag(id, tagId)}
                />
              ) : (
                <span className="text-xs text-slate-500">No targets</span>
              )}
            </span>
            <button
              type="button"
              {...tourFieldAttr('quiz-import.paper-tag-question', 'quiz', id)}
              aria-label={`Tag question ${i + 1}`}
              onClick={() => setPicker({ questionId: id })}
              className="shrink-0 rounded-sm px-2 py-0.5 text-xs font-semibold text-brand-blue-primary hover:bg-brand-blue-lighter/40"
            >
              {targets[id]?.length ? 'Edit' : 'Tag'}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );

  const renderSheet = (sheet: AssembledSheet) => {
    if (!batch) return null;
    const listed = reviewRowsOf(sheet, rowIds, quizSections);
    const blankWaiting = listed.flatMap((r) =>
      r.check === 'blank' ? [r.answer.question] : []
    );
    const overAnswered = overAnsweredSections(
      quizSections,
      new Set([
        ...sheet.answers.flatMap((a) =>
          (a.choice !== null || a.marked?.length) && rowIds[a.question]
            ? [rowIds[a.question]]
            : []
        ),
        ...(sheet.written ?? []).flatMap((w) =>
          w.state === 'ink' ? [w.questionId] : []
        ),
      ])
    );
    const scoreRows = (sheet.written ?? []).filter(
      (w) => !!w.scoreDoubt || !!w.scoreReviewed
    );
    const rubricRows = (sheet.rubrics ?? []).flatMap((r) =>
      r.picks
        .filter((p) => !!p.doubt || !!p.reviewed)
        .map((pick) => ({ rubric: r, pick }))
    );
    const needsAttention =
      listed.length > 0 ||
      scoreRows.length > 0 ||
      rubricRows.length > 0 ||
      sheet.flags.length > 0 ||
      overAnswered.length > 0 ||
      (sheet.kind === 'spare' && !sheet.isBlank);
    if (!needsAttention) return null;
    return (
      <section
        key={sheet.seat}
        className="rounded-xl border border-slate-200 p-3"
        aria-label={sheetLabel(sheet, rosters)}
      >
        <p className="text-sm font-bold text-slate-900">
          {sheetLabel(sheet, rosters)}
        </p>
        {sheet.kind === 'spare' && !sheet.isBlank && (
          <label className="mt-2 block">
            <SectionLabel as="span" size="xs" tracking="wider" block={false}>
              Whose sheet is this?
            </SectionLabel>
            <Select
              anchor={tourFieldAttr(
                'quiz-import.paper-seat-student',
                'quiz',
                String(sheet.seat)
              )}
              aria-label={`Student for seat ${sheet.seat}`}
              value={
                spareAssignments[sheet.seat]
                  ? `${spareAssignments[sheet.seat].rosterId}/${spareAssignments[sheet.seat].studentId}`
                  : ''
              }
              onChange={(value) => {
                const [rosterId, studentId] = value.split('/');
                setSpareAssignments((prev) => {
                  const next = { ...prev };
                  if (rosterId && studentId)
                    next[sheet.seat] = { rosterId, studentId };
                  else delete next[sheet.seat];
                  return next;
                });
              }}
              className="mt-1"
            >
              <option value="">Not assigned (skip this sheet)</option>
              {rosters.map((r) =>
                r.students.map((s) => (
                  <option key={`${r.id}/${s.id}`} value={`${r.id}/${s.id}`}>
                    {s.lastName}, {s.firstName} · {r.name}
                  </option>
                ))
              )}
            </Select>
          </label>
        )}
        {sheet.missingPages.length > 0 && (
          <p className="mt-2 text-xs text-amber-800">
            Page {sheet.missingPages.join(', ')} not found in the scan, so those
            questions import blank.
          </p>
        )}
        {overAnswered.map(({ section, answered }) => (
          <p key={section.id} className="mt-2 text-xs text-amber-800">
            {`${section.title}: ${answered} answered but only ${section.chooseCount} count, so the first ${section.chooseCount} in order are scored.`}
          </p>
        ))}
        {sheet.flags.includes('duplicate-conflict') && (
          <p className="mt-2 text-xs text-amber-800">
            This sheet was scanned twice. The latest scan is shown.
          </p>
        )}
        {blankWaiting.length > 1 && (
          <Button
            type="button"
            {...tourFieldAttr(
              'quiz-import.paper-confirm-blank',
              'quiz',
              String(sheet.seat)
            )}
            onClick={() => markRestBlank(sheet.seat, blankWaiting)}
            variant="quiet"
            textCase="sentence"
            size="sm"
            className="mt-2"
          >
            Confirm {blankWaiting.length} blank rows
          </Button>
        )}
        {listed.length > 0 && (
          <ul className="mt-2 space-y-2">
            {listed.map(({ answer: a, check, reason }) => {
              const crop = crops.get(cropKey(sheet.seat, a.question));
              const meta = metaOf(a.question);
              const settled = check === null;
              return (
                <li
                  key={a.question}
                  className="flex flex-wrap items-center gap-3 rounded-lg bg-slate-50 p-2"
                >
                  <span className="w-8 text-sm font-semibold text-slate-700">
                    {meta.label}.
                  </span>
                  {crop && (
                    <img
                      src={crop}
                      alt={`Question ${meta.label} as scanned`}
                      className="h-10 rounded-sm border border-slate-200 bg-white"
                    />
                  )}
                  <span className="text-xs text-slate-500">
                    {ROW_REASON_TEXT[reason]}
                  </span>
                  <span className="flex flex-wrap gap-1">
                    {meta.letters.map((letter, c) => {
                      const on = meta.multi
                        ? !!a.marked?.includes(c)
                        : settled && a.choice === c;
                      return (
                        <BubbleLetterButton
                          key={letter}
                          letter={letter}
                          on={on}
                          {...tourFieldAttr(
                            'quiz-import.paper-answer-letter',
                            'quiz',
                            `${sheet.seat}-${a.question}-${letter}`
                          )}
                          aria-label={`Question ${meta.label}: ${letter}`}
                          aria-pressed={on}
                          onClick={() =>
                            meta.multi
                              ? setMarked(sheet.seat, a.question, c)
                              : setAnswer(sheet.seat, a.question, c)
                          }
                        />
                      );
                    })}
                    {meta.multi ? (
                      <Button
                        type="button"
                        {...tourFieldAttr(
                          'quiz-import.paper-answer-blank',
                          'quiz',
                          `${sheet.seat}-${a.question}`
                        )}
                        aria-label={`Question ${meta.label}: done`}
                        onClick={() =>
                          setMarked(sheet.seat, a.question, null, true)
                        }
                        variant="quiet"
                        textCase="sentence"
                        size="sm"
                        shape="pill"
                        className="h-7"
                      >
                        {a.marked?.length ? 'Done' : 'Blank'}
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        {...tourFieldAttr(
                          'quiz-import.paper-answer-blank',
                          'quiz',
                          `${sheet.seat}-${a.question}`
                        )}
                        aria-label={`Question ${meta.label}: blank`}
                        aria-pressed={settled && a.choice === null}
                        onClick={() => setAnswer(sheet.seat, a.question, null)}
                        variant="quiet"
                        textCase="sentence"
                        size="sm"
                        shape="pill"
                        className={`h-7 ${
                          settled && a.choice === null
                            ? 'bg-slate-900! text-white! hover:bg-slate-800!'
                            : ''
                        }`}
                      >
                        Blank
                      </Button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {scoreRows.length > 0 && (
          <ul className="mt-2 space-y-2">
            {scoreRows.map((w) => (
              <ScoreReviewRow
                key={w.questionId}
                seat={sheet.seat}
                written={w}
                label={writtenLabelOf(w.questionId, w.label)}
                points={
                  (batch &&
                    printedScoreTotal(batch, sheet.seat, w.questionId)) ??
                  pointsOf(w.questionId)
                }
                crop={crops.get(scoreCropKey(sheet.seat, w.questionId))}
                onScore={(score) => setScore(sheet.seat, w.questionId, score)}
              />
            ))}
          </ul>
        )}
        {rubricRows.length > 0 && (
          <ul className="mt-2 space-y-2">
            {rubricRows.map(({ rubric, pick }) => {
              const info = rubricInfoOf(rubric, pick.criterionId);
              return (
                <RubricReviewRow
                  key={`${rubric.questionId}:${rubric.page}:${pick.criterionId}`}
                  seat={sheet.seat}
                  questionId={rubric.questionId}
                  pick={pick}
                  label={
                    rubric.label ||
                    rubricLabelOf(rubric.page, rubric.questionId)
                  }
                  categoryName={info.name}
                  options={info.options}
                  crop={crops.get(
                    rubricCropKey(
                      sheet.seat,
                      rubric.questionId,
                      rubric.page,
                      pick.criterionId
                    )
                  )}
                  onPick={(levelId) =>
                    setRubricLevel(
                      sheet.seat,
                      rubric.questionId,
                      rubric.page,
                      pick.criterionId,
                      levelId
                    )
                  }
                />
              );
            })}
          </ul>
        )}
      </section>
    );
  };

  const writtenLabelOf = (questionId: string, label?: string) =>
    label !== undefined && label.length > 0
      ? label
      : (writtenLabels.get(questionId) ?? '');

  const renderWritten = () => {
    if (!isV2 || !assembled || !summary) return null;
    const sheets = importSheets.filter(
      (s) => !s.isBlank && (s.written?.length ?? 0) > 0
    );
    if (sheets.length === 0) return null;
    const keys = summary.writtenKeys;
    const done = keys.filter((k) => uploads.get(k) === 'done').length;
    const failed = keys.filter((k) => uploads.get(k) === 'failed').length;
    const missing = keys.filter((k) => !uploads.has(k)).length;
    const over = quota
      ? quota.disabled
        ? summary.inkPages
        : Math.max(0, summary.inkPages - quota.remaining)
      : 0;
    return (
      <section
        className="rounded-xl border border-slate-200 p-3"
        aria-label="Written answers"
      >
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-bold text-slate-900">Written answers</p>
          <span className="text-xs text-slate-500">
            {done === keys.length
              ? 'Uploaded'
              : `Uploading ${done} of ${keys.length}`}
          </span>
        </div>
        {!quota?.disabled && (
          <p className="mt-0.5 text-xs text-slate-600">
            {plural(summary.inkPages, 'page')} to transcribe
          </p>
        )}
        {quota?.disabled ? (
          <p className="mt-1 text-xs text-amber-800">
            Transcription is off, so written answers import without typed text.
          </p>
        ) : (
          over > 0 && (
            <p className="mt-1 text-xs text-amber-800">
              {`${plural(over, 'page')} over today's transcription limit will be transcribed later.`}
            </p>
          )
        )}
        {failed > 0 && (
          <p className="mt-1 flex items-center gap-2 text-xs text-amber-800">
            {plural(failed, 'crop')} failed to upload.
            <button
              type="button"
              {...tourTypeAttr('quiz-import.paper-retry-upload', 'quiz')}
              onClick={() => uploaderRef.current?.retryFailed()}
              className="rounded-sm px-2 py-0.5 font-semibold text-brand-blue-primary hover:bg-brand-blue-lighter/40"
            >
              Retry
            </button>
          </p>
        )}
        {missing > 0 && (
          <p className="mt-1 text-xs text-amber-800">
            {`${plural(missing, 'crop')} did not upload from the computer that read the scan. Scan the stack again to import.`}
          </p>
        )}
        <ul className="mt-2 space-y-2">
          {sheets.map((sheet) => (
            <li key={sheet.seat}>
              <p className="text-xs font-semibold text-slate-700">
                {sheetLabel(sheet, rosters)}
              </p>
              <div className="mt-1 flex flex-wrap gap-2">
                {(sheet.written ?? []).map((w) => {
                  const k = writtenCropKey(sheet.seat, w.questionId);
                  const url = thumbs.get(k);
                  const label = writtenLabelOf(w.questionId, w.label);
                  const blank = w.state === 'blank';
                  return (
                    <figure
                      key={w.questionId}
                      className={`w-28 rounded-lg border bg-white p-1 ${
                        blank
                          ? 'border-dashed border-slate-300'
                          : 'border-slate-200'
                      }`}
                    >
                      {url ? (
                        <img
                          src={url}
                          alt={`Handwritten answer, question ${label}`}
                          className="h-16 w-full object-contain"
                        />
                      ) : (
                        <div className="h-16 w-full rounded-sm bg-slate-50" />
                      )}
                      <figcaption className="mt-0.5 flex justify-between text-xs text-slate-600">
                        <span>{label}.</span>
                        {w.score !== undefined && !w.scoreDoubt ? (
                          <span className="font-semibold text-slate-700">
                            {`Score ${w.score}`}
                          </span>
                        ) : (
                          blank && (
                            <span className="font-semibold text-slate-500">
                              Blank
                            </span>
                          )
                        )}
                      </figcaption>
                    </figure>
                  );
                })}
              </div>
            </li>
          ))}
        </ul>
      </section>
    );
  };

  const renderKeptPages = () => {
    if (!pageScan || pageScan.pages.length === 0) return null;
    const keys = pageScan.pages.map((p) => keptPageKey(p.seat, p.page));
    const done = keys.filter((k) => uploads.get(k) === 'done').length;
    const failed = keys.filter((k) => uploads.get(k) === 'failed').length;
    const copies = (n: number) => plural(n, 'page copy', 'page copies');
    const settled = done + failed === keys.length;
    return (
      <p
        className={`flex flex-wrap items-center gap-x-2 text-xs ${
          settled && failed > 0 ? 'text-amber-800' : 'text-slate-600'
        }`}
      >
        {!settled
          ? `Saving ${done} of ${copies(keys.length)}`
          : failed === 0
            ? `${copies(keys.length)} saved`
            : `${copies(failed)} did not upload.`}
        {settled && failed > 0 && (
          <button
            type="button"
            {...tourTypeAttr('quiz-import.paper-retry-pages', 'quiz')}
            onClick={() => uploaderRef.current?.retryFailed()}
            className="rounded-sm px-2 py-0.5 font-semibold text-brand-blue-primary hover:bg-brand-blue-lighter/40"
          >
            Retry
          </button>
        )}
      </p>
    );
  };

  const renderReview = () => {
    if (!assembled || !summary) return null;
    const problems = [
      ...assembled.unreadablePages.map(
        (p) => `Page ${p + 1}: could not be read`
      ),
      ...assembled.foreignPages.map(
        (p) => `Page ${p + 1}: belongs to a different batch`
      ),
      ...assembled.unknownPages.map(
        (p) => `Page ${p + 1}: seat or page number not in this batch`
      ),
    ];
    const blankSheets = importSheets.filter((s) => s.isBlank);
    const hasWrittenBoxes = !!batch?.pageMaps?.some((m) =>
      m.items.some((item) => item.kind === 'written')
    );
    const pageCount =
      batch && isV2 && hasWrittenBoxes ? sheetPageCount(batch) : 0;
    return (
      <div className="space-y-4 px-5 pb-5 pt-4">
        <p className="text-sm text-slate-700">
          <strong>{summary.ready}</strong> sheet{summary.ready === 1 ? '' : 's'}{' '}
          ready to import
          {summary.doubtful > 0 && (
            <>
              , <strong>{summary.doubtful}</strong> row
              {summary.doubtful === 1 ? '' : 's'} to check
            </>
          )}
          {summary.doubtfulScores > 0 && (
            <>
              , <strong>{summary.doubtfulScores}</strong> score
              {summary.doubtfulScores === 1 ? '' : 's'} to review
            </>
          )}
          {summary.doubtfulRubrics > 0 && (
            <>
              , <strong>{summary.doubtfulRubrics}</strong> rubric{' '}
              {summary.doubtfulRubrics === 1 ? 'category' : 'categories'} to
              review
            </>
          )}
          {summary.blank > 0 && (
            <>
              , {summary.blank} blank sheet{summary.blank === 1 ? '' : 's'}{' '}
              unused
            </>
          )}
          {summary.unassigned > 0 && (
            <>
              , {summary.unassigned} spare{summary.unassigned === 1 ? '' : 's'}{' '}
              unassigned
            </>
          )}
          {summary.missingStudent > 0 && (
            <>, {summary.missingStudent} no longer on a roster</>
          )}
          .
        </p>
        {pageCount > 1 && (
          <label className="block">
            <SectionLabel as="span" size="xs" tracking="wider" block={false}>
              Pages to import
            </SectionLabel>
            <Select
              anchor={tourTypeAttr('quiz-import.paper-skip-page', 'quiz')}
              value={String(skipPage ?? '')}
              onChange={(value) => setSkipPage(value ? Number(value) : null)}
              className="mt-1"
            >
              <option value="">All pages</option>
              {Array.from({ length: pageCount }, (_, i) => (
                <option key={i + 1} value={i + 1}>
                  Skip page {i + 1}
                </option>
              ))}
            </Select>
            {skipPage !== null && (
              <span className="mt-1 block text-xs text-slate-600">
                Answers on page {skipPage} are not imported.
              </span>
            )}
          </label>
        )}
        {renderKey()}
        {questionIds.length > 0 && renderTargets()}
        {importSheets.map(renderSheet)}
        {renderWritten()}
        {renderKeptPages()}
        {problems.length > 0 && (
          <section className="rounded-xl border border-amber-200 bg-amber-50 p-3">
            <p className="text-sm font-bold text-amber-900">Pages set aside</p>
            <ul className="mt-1 space-y-0.5 text-xs text-amber-800">
              {problems.map((p) => (
                <li key={p}>• {p}</li>
              ))}
            </ul>
          </section>
        )}
        {blankSheets.length > 0 && (
          <p className="text-xs text-slate-500">
            Unused: {blankSheets.map((s) => sheetLabel(s, rosters)).join('; ')}.
          </p>
        )}
      </div>
    );
  };

  const renderKeptList = (
    title: string,
    rows: { seat: number; questionId: string; detail?: string }[],
    hint?: string
  ) => {
    if (rows.length === 0) return null;
    return (
      <section className="rounded-xl border border-slate-200 p-3">
        <p className="text-sm font-bold text-slate-900">{title}</p>
        {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
        <ul className="mt-2 space-y-0.5 text-sm text-slate-700">
          {rows.map((row) => {
            const sheet = assembled?.sheets.find((s) => s.seat === row.seat);
            return (
              <li key={`${row.seat}:${row.questionId}`}>
                {sheet ? sheetLabel(sheet, rosters) : `Seat ${row.seat}`}
                {` · question ${writtenLabelOf(row.questionId)}`}
                {row.detail && ` · ${row.detail}`}
              </li>
            );
          })}
        </ul>
      </section>
    );
  };

  const renderKeptLists = (done: ImportResult) => {
    const {
      keptWritten,
      keptScores,
      keptRubrics,
      skippedRubrics: skipped,
    } = keptListsOf(done);
    const scaledScores = keptScores.filter((k) => k.reason === 'scaled');
    const manualScores = keptScores.filter((k) => k.reason !== 'scaled');
    const skippedByAnswer = new Map<
      string,
      {
        seat: number;
        questionId: string;
        names: string[];
        criterionIds: Set<string>;
        removed: number;
      }
    >();
    for (const { seat, questionId, criterionId } of skipped) {
      const key = `${seat}:${questionId}`;
      const row = skippedByAnswer.get(key) ?? {
        seat,
        questionId,
        names: [],
        criterionIds: new Set<string>(),
        removed: 0,
      };
      skippedByAnswer.set(key, row);
      if (row.criterionIds.has(criterionId)) continue;
      row.criterionIds.add(criterionId);
      const name = criterionOf(questionId, criterionId)?.name;
      if (name) row.names.push(name);
      else row.removed += 1;
    }
    return (
      <>
        {renderKeptList(
          `${plural(keptWritten.length, 'written answer')} kept`,
          keptWritten,
          'Already graded or edited, so the new scan did not replace them.'
        )}
        {renderKeptList(
          manualScores.length === 1
            ? 'Manually graded score is kept'
            : 'Manually graded scores are kept',
          manualScores.map((k) => ({ ...k, detail: `paper score ${k.score}` }))
        )}
        {renderKeptList(
          scaledScores.length === 1 ? 'Score is kept' : 'Scores are kept',
          scaledScores
        )}
        {renderKeptList(
          keptRubrics.length === 1
            ? 'Manually graded rubric is kept'
            : 'Manually graded rubrics are kept',
          keptRubrics
        )}
        {renderKeptList(
          'Skipped rubric categories',
          [...skippedByAnswer.values()].map(
            ({ seat, questionId, names, removed }) => ({
              seat,
              questionId,
              detail: [
                ...names,
                ...(removed > 0
                  ? [plural(removed, 'removed category', 'removed categories')]
                  : []),
              ].join(', '),
            })
          ),
          'No longer in the rubric.'
        )}
      </>
    );
  };

  const renderDone = () => {
    if (!result) return null;
    return (
      <div className="space-y-4 px-5 pb-5 pt-4">
        <div className="flex items-start gap-3">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
          <div>
            <p className="text-sm font-bold text-slate-900">
              {result.written.length} response
              {result.written.length === 1 ? '' : 's'} imported
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Grade and publish them in Results.
            </p>
            {(result.pagesQueued ?? 0) > 0 && (
              <p className="mt-1 text-xs text-slate-600">
                {plural(result.pagesQueued ?? 0, 'page')} of handwriting queued
                to transcribe.
              </p>
            )}
            {(result.pagesOverQuota ?? 0) > 0 && (
              <p className="mt-1 text-xs text-amber-800">
                {`${plural(result.pagesOverQuota ?? 0, 'page')} over today's limit will be transcribed later.`}
              </p>
            )}
            {pagesNotKept > 0 && (
              <p className="mt-1 text-xs text-amber-800">
                {`${plural(pagesNotKept, 'page copy', 'page copies')} did not upload. Their answers imported.`}
              </p>
            )}
          </div>
        </div>
        {renderKeptLists(result)}
        {result.collisions.length > 0 && (
          <section className="rounded-xl border border-amber-200 bg-amber-50 p-3">
            <p className="text-sm font-bold text-amber-900">
              {result.collisions.length} student
              {result.collisions.length === 1
                ? ' already has'
                : 's already have'}{' '}
              a response here
            </p>
            <p className="mt-0.5 text-xs text-amber-800">
              Tick a sheet to replace that response with the paper one.
            </p>
            <ul className="mt-2 space-y-1">
              {result.collisions.map((c) => {
                const sheet = assembled?.sheets.find((s) => s.seat === c.seat);
                return (
                  <li key={c.seat} className="flex items-center gap-2 text-sm">
                    <Checkbox
                      anchor={tourFieldAttr(
                        'quiz-import.paper-replace-seat',
                        'quiz',
                        String(c.seat)
                      )}
                      ariaLabel={`Replace seat ${c.seat}`}
                      checked={replaceSeats.has(c.seat)}
                      onChange={(checked) =>
                        setReplaceSeats((prev) => {
                          const next = new Set(prev);
                          if (checked) next.add(c.seat);
                          else next.delete(c.seat);
                          return next;
                        })
                      }
                    />
                    <span>
                      {sheet ? sheetLabel(sheet, rosters) : `Seat ${c.seat}`}
                      <span className="ml-2 text-xs text-amber-800">
                        {c.fromOtherBatch
                          ? 'from an earlier paper import'
                          : 'answered on a device'}
                        {c.existingSubmittedAt
                          ? ` · ${formatMonthDayYear(c.existingSubmittedAt)}`
                          : ''}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
            <button
              type="button"
              {...tourTypeAttr('quiz-import.paper-replace-submit', 'quiz')}
              onClick={() => void handleReplace()}
              disabled={replaceSeats.size === 0}
              className="mt-3 rounded-lg bg-amber-700 px-3 py-1.5 text-sm font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
            >
              Replace selected
            </button>
          </section>
        )}
      </div>
    );
  };

  const uploadBlocked =
    isV2 &&
    !!summary &&
    summary.writtenKeys.some((k) => {
      const status = uploads.get(k);
      return status === undefined || status === 'failed';
    });

  const footer =
    step === 'review' ? (
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          {...tourTypeAttr('quiz-import.paper-back', 'quiz')}
          onClick={() => setStep('setup')}
          variant="quiet"
          textCase="sentence"
        >
          Back
        </Button>
        <Button
          type="button"
          {...tourTypeAttr('quiz-import.paper-import', 'quiz')}
          onClick={() => void handleImport()}
          disabled={
            !canImport ||
            summary?.ready === 0 ||
            (summary?.doubtful ?? 0) > 0 ||
            uploadBlocked
          }
          textCase="sentence"
        >
          Import {summary?.ready ?? 0} sheet{summary?.ready === 1 ? '' : 's'}
        </Button>
      </div>
    ) : step === 'done' ? (
      <div className="flex justify-end">
        <Button
          type="button"
          {...tourTypeAttr('quiz-import.paper-done', 'quiz')}
          onClick={onClose}
          textCase="sentence"
        >
          Done
        </Button>
      </div>
    ) : undefined;

  return (
    <Modal
      isOpen
      onClose={onClose}
      ariaLabel="Import responses"
      maxWidth="max-w-2xl"
      contentClassName=""
      customHeader={header}
      footer={footer}
    >
      {step === 'setup' && renderSetup()}
      {(step === 'reading' || step === 'importing') && (
        <div className="flex items-center gap-3 px-5 py-8 text-sm text-slate-600">
          <Spinner size="md" />
          {progress || (step === 'reading' ? 'Reading…' : 'Importing…')}
        </div>
      )}
      {step === 'review' && renderReview()}
      {step === 'done' && renderDone()}
      {picker && (
        <TargetPicker
          open
          initial={'all' in picker ? [] : (targets[picker.questionId] ?? [])}
          onApply={applyTags}
          onClose={() => setPicker(null)}
          allowReplace={'all' in picker}
          title={
            'all' in picker
              ? 'Tag every question'
              : `Question ${questionIds.indexOf(picker.questionId) + 1} targets`
          }
        />
      )}
    </Modal>
  );
};
