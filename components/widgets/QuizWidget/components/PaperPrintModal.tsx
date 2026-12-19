import { Button } from '@/components/common/Button';
import { StudentNameList } from '@/components/common/StudentNameList';
import { promptLabel } from '@/utils/quizPromptText';
import {
  choicePictureFields,
  groupPictureFields,
} from '@/utils/quizAnswerImages';
import { plainPromptText } from '@/utils/promptMath';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { ToggleRow } from '@/components/common/ToggleRow';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AlertTriangle, Printer, Share2, X } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { AssignStepper } from '@/components/common/library/assignStepper/AssignStepper';
import {
  getAssignStepTitle,
  type AssignStepDef,
} from '@/components/common/library/assignStepper/assignSteps';
import { ClassChecklist } from '@/components/common/library/assignStepper/ClassChecklist';
import { StudentPickMenu } from '@/components/common/library/assignStepper/StudentPickMenu';
import {
  EMPTY_ASSIGN_CLASSES_VALUE,
  formatClassesValue,
  type AssignClassesValue,
} from '@/components/common/library/assignStepper/assignClassesValue';
import { SharingStep } from '@/components/common/library/assignStepper/SharingStep';
import {
  formatSharingValue,
  isSharingStepAvailable,
  PICK_A_PLC,
  sharingNeedsPlc,
  type SharingStepValue,
} from '@/components/common/library/assignStepper/SharingStep.format';
import {
  paperSelectedStudentIds,
  paperStudentRef,
} from '@/utils/paperAssignClasses';
import { useAuth } from '@/context/useAuth';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import { uploadDriveAsset } from '@/utils/driveAssetUpload';
import { usePaperSheetImageSharing } from '@/hooks/usePaperSheetImageSharing';
import { usePaperSheetStimulusImages } from '@/hooks/usePaperSheetStimulusImages';
import type {
  ClassRoster,
  PaperBatch,
  PaperBoxSize,
  PaperBoxStyle,
  PaperPageMap,
  PaperSheetStimulus,
  Plc,
  QuizData,
  QuizQuestion,
} from '@/types';
import { pageCountForQuestions, paperGridOf } from '@/utils/paperSheetLayout';
import {
  isPdf,
  openPdfPages,
  pdfPageFileName,
  pdfPageLabel,
  type PdfPages,
} from '@/utils/paperSheetPdfPage';
import { stimulusLoadErrorMessage } from '@/utils/paperSheetStimulusImages';
import {
  SHEET_IMAGE_FOLDER,
  shareSheetImagesPrompt,
} from '@/utils/paperSheetStimulusSharing';
import { PaperSheetStimuliSection } from './PaperSheetStimuliSection';
import { PaperPrintPreview, type PaperPreviewZoom } from './PaperPrintPreview';
import {
  BoxImageSelect,
  type BoxTourAttrs,
  BoxSizeSelect,
  BoxStyleSelect,
  WrittenBoxRow,
} from './PaperWrittenBoxControls';
import { rubricOfQuestion, rubricsJobField } from '@/utils/paperRubricPage';
import {
  analyzePaperQuiz,
  paperBlankLetters,
  paperGroupShape,
  matchingPairs,
  paperRubricInputs,
  planPaperBatch,
  type PaperExclusionReason,
  type PaperQuizAnalysis,
} from '@/utils/paperSheetPlan';
import {
  planPaperPages,
  type PaperSheetEntry,
  type PlanPaperPagesResult,
} from '@/utils/paperPageMap';
import { browserStemMeasure, stemLinesById } from '@/utils/paperStemLines';
import { withPaperBlankStimuli } from '@/utils/paperBlankChoices';
import { MAX_SHEET_PAGE } from '@/utils/paperSheetMarker';
import {
  PAPER_HANDWRITTEN_FEATURE,
  PAPER_MAX_BOX_PAGES,
  PAPER_SCORE_BUBBLES_FEATURE,
  PAPER_RUBRIC_PAGES_FEATURE,
  letteredBlanks,
  changedPaperBoxSetup,
  paperBoxImageChoices,
  withPaperBoxSizes,
  withPaperBoxStyles,
  paperBoxStyleOf,
  paperBoxLines,
  PAPER_FULL_PAGE_LINES,
  type PaperBoxStylePick,
} from '@/utils/paperWritten';
import { splitBlanks } from '@/utils/quizFibBlanks';
import { blankTypeOf } from '@/utils/quizBlankTypes';
import {
  buildPaperSheetsPreviewPages,
  type PaperPreviewPage,
  printPaperSheets,
  type PaperGroupText,
  type PaperPrintJob,
  type PaperPromptPage,
} from '@/utils/paperSheetPrint';
import {
  browserBlockMeasure,
  estimateBlockMm,
  paginateStimuli,
  planSheetStimuli,
  type BlockMeasure,
  type SheetStimulusBlock,
} from '@/utils/paperSheetStimulusBlocks';
import { paperPrintWords } from '@/utils/paperPrintWords';
import {
  MAX_SECTION_HEADING_MM,
  sheetSectionHeadings,
} from '@/utils/paperSheetSections';
import {
  blockPromptRows,
  layoutSheetStimuli,
  type SheetStimuliSet,
} from '@/utils/paperSheetStimuliLayout';
import {
  planPaperVersions,
  printVersionsFor,
  promptAnalysis,
  promptPagesFor,
  promptRowsFor,
  promptQuestionIds,
  groupTextsFor,
  sheetRowSlots,
  versionSheetQuestions,
  versionStemLines,
} from '@/utils/paperSheetVersions';
import type { ResolvedQuizAssignment } from '@/utils/questionBanks';
import {
  PAPER_TEST_PACKET_STYLES,
  paperTestPacketCopies,
  type PaperTestJob,
} from '@/utils/paperTestPrint';
import { attachPaperTestStimuli } from '@/utils/paperTestStimuli';
import { usePaperTestStimulusFiles } from '@/hooks/usePaperTestStimulusFiles';
import type {
  PrintedSupport,
  PrintedTranslation,
} from '@/utils/paperPrintedVersions';
import {
  chooseLineFor,
  sectionOfQuestion,
  sessionSectionsFor,
} from '@/utils/quizSections';
import { compareLastFirst, lastFirst } from '@/utils/studentName';
import { buildPrintStudentTree } from '@/utils/quizResultsPrintTree';
import { PrintStudentTree, type PrintTreeStudent } from './PrintStudentTree';
import { SectionLabel } from '@/components/common/SectionLabel';
import { IconButton } from '@/components/common/IconButton';
import { Select } from '@/components/common/Select';

const printBoxTour = (key: string): BoxTourAttrs => {
  const attrs = {
    size: tourFieldAttr('quiz-print.written-box-size', 'quiz', key),
    style: tourFieldAttr('quiz-print.written-box-style', 'quiz', key),
    image: tourFieldAttr('quiz-print.written-box-image', 'quiz', key),
    pages: tourFieldAttr('quiz-print.written-box-pages', 'quiz', key),
    lines: tourFieldAttr('quiz-print.written-box-lines', 'quiz', key),
  };
  return (part) => attrs[part];
};

const MAX_SPARES = 20;
const MODIFIED_NEXT =
  'Students marked Modified print on their own copies next.';
const MAX_BLANK_COPIES = 40;
const NO_PICKS: ReadonlySet<string> = new Set();
const NO_SHEET_STIMULI: PaperSheetStimulus[] = [];
const SWITCH_LABEL = 'text-sm font-semibold text-slate-700';
const PAPER_COPIES_CHOICE_FEATURE = 'paper-copies-choice';
const MAX_SHEET_IMAGE_BYTES = 10 * 1024 * 1024;

async function imagePixelSize(
  file: Blob
): Promise<{ widthPx: number; heightPx: number } | null> {
  const url = URL.createObjectURL(file);
  try {
    const size = await new Promise<{
      widthPx: number;
      heightPx: number;
    } | null>((resolve) => {
      const img = new Image();
      img.onload = () =>
        resolve({ widthPx: img.naturalWidth, heightPx: img.naturalHeight });
      img.onerror = () => resolve(null);
      img.src = url;
    });
    return size;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const EXCLUSION_FIX =
  'Return to the question editor or print without this question.';
const EXCLUSION_REASONS: Record<PaperExclusionReason, string> = {
  recording: `Cannot print recordings. ${EXCLUSION_FIX}`,
  'too-many-choices': `Cannot print questions with more than 20 answers. ${EXCLUSION_FIX}`,
  'too-few-choices': `Cannot print questions with fewer than 2 answers. ${EXCLUSION_FIX}`,
  'question-type': `Cannot print written questions. ${EXCLUSION_FIX}`,
  'bank-slot': `Cannot print question bank pulls. ${EXCLUSION_FIX}`,
};

const partChoicesFor = (
  q: QuizQuestion
): { partChoices?: readonly number[] } => {
  const partChoices = paperGroupShape(q)?.partChoices;
  return partChoices ? { partChoices } : {};
};

export interface PaperAssignPicks {
  batchId: string;
  rosterIds: string[];
  periodNames: string[];
  sharing: SharingStepValue | null;
  quiz?: QuizData;
  resolved?: ResolvedQuizAssignment;
}

export interface PaperAssignOptions {
  plcs: readonly Plc[];
  initialSharing: SharingStepValue;
  onCreateAssignment: (picks: PaperAssignPicks) => Promise<void>;
}

interface PaperPrintModalProps {
  quiz: QuizData;
  assign?: PaperAssignOptions;
  group?: PaperPrintGroup;
  rosters: ClassRoster[];
  onSaveBatch: (batch: PaperBatch) => Promise<void>;
  onSavePrintSetup?: (setup: PaperPrintSetup) => Promise<QuizData | undefined>;
  inPlcGroup?: boolean;
  onClose: () => void;
  onError: (message: string) => void;
  resolved?: ResolvedQuizAssignment;
  print?: typeof printPaperSheets;
  onPrintModified?: (students: PaperCopyStudent[]) => void;
}

export interface PaperPrintGroup {
  label: string;
  students: Record<string, readonly string[]>;
  supports?: readonly PrintedSupport[];
  translation?: PrintedTranslation;
  servedQuestionIds?: readonly string[];
  blank?: boolean;
  pickable?: readonly PaperCopyStudent[];
}

export interface PaperCopyStudent {
  rosterId: string;
  studentId: string;
  modified?: boolean;
}

const copyKey = (s: Pick<PaperCopyStudent, 'rosterId' | 'studentId'>) =>
  `${s.rosterId}/${s.studentId}`;

export interface PaperPrintSetup {
  stimuli: PaperSheetStimulus[];
  boxSizes: Record<string, PaperBoxSize>;
  boxStyles: Record<string, PaperBoxStylePick>;
}

const tooManyPagesMessage = (pageCount: number): string =>
  `This sheet needs ${pageCount} pages. The most one sheet can print is ${MAX_SHEET_PAGE}.`;

export const PaperPrintModal: React.FC<PaperPrintModalProps> = ({
  quiz: savedQuiz,
  assign,
  group,
  rosters,
  onSaveBatch,
  onSavePrintSetup,
  inPlcGroup = false,
  onClose,
  onError,
  resolved: resolvedBanks,
  print = printPaperSheets,
  onPrintModified,
}) => {
  const { driveService } = useGoogleDrive();
  const { canAccessFeature } = useAuth();
  const writtenOn = canAccessFeature(PAPER_HANDWRITTEN_FEATURE);
  const scoreBubbles =
    writtenOn && canAccessFeature(PAPER_SCORE_BUBBLES_FEATURE);
  const rubricPages = writtenOn && canAccessFeature(PAPER_RUBRIC_PAGES_FEATURE);
  const [boxSizes, setBoxSizes] = useState<Record<string, PaperBoxSize>>({});
  const [answersOnly, setAnswersOnly] = useState(false);
  const [previewZoom, setPreviewZoom] = useState<PaperPreviewZoom>('width');
  const [boxStyles, setBoxStyles] = useState<Record<string, PaperBoxStylePick>>(
    {}
  );
  const blankWords = useMemo(
    () => paperPrintWords(group?.translation?.language),
    [group?.translation?.language]
  );
  const quiz = useMemo(
    () =>
      withPaperBlankStimuli(
        withPaperBoxStyles(withPaperBoxSizes(savedQuiz, boxSizes), boxStyles),
        blankWords,
        { bubbles: true }
      ),
    [savedQuiz, boxSizes, boxStyles, blankWords]
  );
  const [groupStudentIds] = useState<Record<string, Set<string>>>(() =>
    Object.fromEntries(
      Object.entries(group?.students ?? {}).map(([id, ids]) => [
        id,
        new Set(ids),
      ])
    )
  );
  const pickable = group?.pickable;
  const switchesOn = canAccessFeature(PAPER_COPIES_CHOICE_FEATURE);
  const copiesChoiceOn = !!pickable && switchesOn;
  const [blankOn, setBlankOn] = useState(false);
  const [studentsOn, setStudentsOn] = useState(false);
  const [studentPicks, setCopyPicks] = useState<ReadonlySet<string>>(new Set());
  const copyPicks = copiesChoiceOn && !studentsOn ? NO_PICKS : studentPicks;
  const modifiedSentRef = useRef(false);
  const modifiedPicks = useMemo(
    () =>
      (pickable ?? []).filter((s) => s.modified && copyPicks.has(copyKey(s))),
    [pickable, copyPicks]
  );
  const copyTree = useMemo(
    () =>
      buildPrintStudentTree(
        (pickable ?? []).map((s) => ({
          key: copyKey(s),
          period: rosters.find((r) => r.id === s.rosterId)?.name ?? null,
        })),
        rosters,
        []
      ),
    [pickable, rosters]
  );
  const copyTreeStudents = useMemo(() => {
    const out = new Map<string, PrintTreeStudent>();
    for (const s of pickable ?? []) {
      const st = rosters
        .find((r) => r.id === s.rosterId)
        ?.students.find((x) => x.id === s.studentId);
      if (!st) continue;
      out.set(copyKey(s), {
        key: copyKey(s),
        name: lastFirst(st),
        ...(s.modified ? { detail: 'Modified' } : {}),
      });
    }
    return out;
  }, [pickable, rosters]);
  const pickedStudentIds = useMemo(() => {
    if (!pickable) return groupStudentIds;
    const out: Record<string, Set<string>> = {};
    for (const s of pickable)
      if (!s.modified && copyPicks.has(copyKey(s)))
        (out[s.rosterId] ??= new Set()).add(s.studentId);
    return out;
  }, [pickable, copyPicks, groupStudentIds]);
  const [classes, setClasses] = useState<AssignClassesValue>(
    EMPTY_ASSIGN_CLASSES_VALUE
  );
  const [sharingPick, setSharingValue] = useState<SharingStepValue | null>(
    null
  );
  const sharingValue: SharingStepValue = sharingPick ??
    assign?.initialSharing ?? { plcMode: false, plcId: '' };
  const committedRef = useRef<{
    batch: PaperBatch;
    sheets: ReturnType<typeof planPaperBatch>['sheets'];
    assigned: boolean;
    picks: string;
  } | null>(null);
  const selectedStudentIds = useMemo(
    () =>
      assign ? paperSelectedStudentIds(classes, rosters) : pickedStudentIds,
    [assign, classes, rosters, pickedStudentIds]
  );
  const [spareInput, setSpareCount] = useState(() =>
    copiesChoiceOn
      ? Math.min(MAX_BLANK_COPIES, pickable?.length ?? 0)
      : group
        ? 0
        : 2
  );
  const spareCount = copiesChoiceOn && !blankOn ? 0 : spareInput;
  const copiesMode = !!pickable || !!group?.blank;
  const maxSpares = copiesMode ? MAX_BLANK_COPIES : MAX_SPARES;
  const selectionsForPrint = useMemo(
    () =>
      rosters
        .map((roster) => ({
          roster,
          students: [...roster.students]
            .sort(compareLastFirst)
            .filter((s) => selectedStudentIds[roster.id]?.has(s.id)),
        }))
        .filter((s) => s.students.length > 0),
    [rosters, selectedStudentIds]
  );

  const resolvedSetup = useMemo(
    () =>
      resolvedBanks
        ? withPaperBoxStyles(
            withPaperBoxSizes(resolvedBanks, boxSizes),
            boxStyles
          )
        : null,
    [resolvedBanks, boxSizes, boxStyles]
  );
  const resolvedForPrint = useMemo(
    () =>
      resolvedSetup
        ? withPaperBlankStimuli(resolvedSetup, blankWords, { bubbles: true })
        : null,
    [resolvedSetup, blankWords]
  );
  const [drawSeed] = useState(() => crypto.randomUUID());
  const [lockedFormCount, setLockedFormCount] = useState<number | null>(null);
  const formCount =
    lockedFormCount ??
    Math.max(
      1,
      selectionsForPrint.reduce((n, s) => n + s.students.length, 0) + spareCount
    );
  const versionPlan = useMemo(() => {
    if (!resolvedForPrint?.sessionSlots.length) return null;
    try {
      return planPaperVersions(
        quiz,
        resolvedForPrint,
        {
          written: writtenOn,
          fib: true,
          groups: true,
          blanks: true,
          scoreBubbles,
          rubricPages,
        },
        { count: formCount, seed: drawSeed }
      );
    } catch {
      return null;
    }
  }, [
    resolvedForPrint,
    quiz,
    writtenOn,
    scoreBubbles,
    rubricPages,
    formCount,
    drawSeed,
  ]);
  const analysis = useMemo(() => {
    if (versionPlan) return versionPlan.template;
    return promptAnalysis(
      quiz,
      analyzePaperQuiz(quiz, {
        written: writtenOn,
        fib: true,
        groups: true,
        blanks: true,
        scoreBubbles,
        rubricPages,
      })
    );
  }, [versionPlan, quiz, writtenOn, scoreBubbles, rubricPages]);
  const [printing, setPrinting] = useState(false);

  const questionsById = useMemo(
    () =>
      versionPlan?.questionsById ??
      new Map((quiz.questions ?? []).map((q) => [q.id, q])),
    [versionPlan, quiz.questions]
  );
  const quizStimuli = useMemo(
    () => versionPlan?.stimuli ?? quiz.stimuli ?? [],
    [versionPlan, quiz.stimuli]
  );
  const blankChoices = [...questionsById.values()].some(
    (q) => q.type === 'FIB' && blankTypeOf(q) !== 'typed'
  );
  const testStimuli = useMemo(() => {
    if (answersOnly) return [];
    const entries = versionPlan
      ? versionPlan.versions.flatMap((v) => v.analysis.entries)
      : analysis.entries;
    const used = new Set(
      entries.flatMap((e) => questionsById.get(e.questionId)?.stimulusIds ?? [])
    );
    return quizStimuli.filter((s) => used.has(s.id));
  }, [answersOnly, versionPlan, analysis.entries, questionsById, quizStimuli]);
  const testStimulusFiles = usePaperTestStimulusFiles(testStimuli);
  const promptIds = useMemo(
    () =>
      answersOnly
        ? new Set<string>()
        : (versionPlan?.promptIds ??
          promptQuestionIds(analysis, questionsById, quizStimuli)),
    [answersOnly, versionPlan, analysis, questionsById, quizStimuli]
  );
  const promptPages = useMemo(
    () => promptPagesFor(promptIds, questionsById, quizStimuli),
    [promptIds, questionsById, quizStimuli]
  );
  const promptSets = useMemo(
    () => [
      promptPages,
      ...(versionPlan && !answersOnly
        ? printVersionsFor(versionPlan, {}, false).map((v) => v.prompts ?? {})
        : []),
    ],
    [promptPages, versionPlan, answersOnly]
  );
  const promptRows = useMemo(
    () => promptRowsFor(promptSets, !!versionPlan),
    [promptSets, versionPlan]
  );
  const sheetQuestions = useMemo(
    () =>
      analysis.rows.flatMap((r) => {
        const q = questionsById.get(r.questionId);
        return q ? [q] : [];
      }),
    [analysis.rows, questionsById]
  );
  const groupQuestions = useMemo(
    () =>
      analysis.groups.flatMap((g) => {
        const q = questionsById.get(g.questionId);
        return q ? [q] : [];
      }),
    [analysis.groups, questionsById]
  );
  const lettered = useMemo(
    () => [...sheetQuestions, ...groupQuestions],
    [sheetQuestions, groupQuestions]
  );
  const rowSlots = useMemo(() => sheetRowSlots(analysis), [analysis]);

  const writtenCount = analysis.written.length;
  const questionCount = analysis.rows.length + analysis.groups.length;
  const showChoiceCount = questionCount > 0;
  const blankAnswersOf = (a: typeof analysis): Record<string, string[]> =>
    Object.fromEntries(
      a.written.flatMap((w) => {
        const q = questionsById.get(w.questionId);
        return q?.type === 'FIB'
          ? [[w.questionId, splitBlanks(q.correctAnswer)]]
          : [];
      })
    );
  const choiceCount = analysis.sheetChoiceCount;

  const [sheetStimuliInput, setSheetStimuli] = useState<PaperSheetStimulus[]>(
    quiz.paperSheetStimuli ?? []
  );
  const [resourcesOn, setResourcesOn] = useState(sheetStimuliInput.length > 0);
  const sheetStimuli =
    switchesOn && !resourcesOn ? NO_SHEET_STIMULI : sheetStimuliInput;
  const [stimulusBusy, setStimulusBusy] = useState(false);
  const columnsPerPage = sheetStimuli.length > 0 ? 1 : 2;
  const sections = useMemo(() => sessionSectionsFor(quiz), [quiz]);
  const blockMeasure = useMemo(
    (): BlockMeasure => browserBlockMeasure() ?? estimateBlockMm,
    []
  );
  const sectionHeads = useMemo(
    () =>
      sheetSectionHeadings(
        quiz,
        analysis.entries.map((e) => e.questionId),
        blockMeasure
      ),
    [quiz, analysis.entries, blockMeasure]
  );
  const headingsNeedTestPaper =
    Object.keys(sectionHeads).length > 0 &&
    (!!versionPlan ||
      Object.values(sectionHeads).some(
        (b) => b.heightMm > MAX_SECTION_HEADING_MM
      ) ||
      analysis.entries.some(
        (e) =>
          e.kind === 'written' &&
          !!sectionHeads[e.questionId] &&
          (promptIds.has(e.questionId) ||
            paperBoxLines(e.size) >= PAPER_FULL_PAGE_LINES ||
            !!questionsById.get(e.questionId)?.stimulusIds?.length)
      ));
  const questionTextLayout =
    !answersOnly && sheetStimuli.length === 0 && !headingsNeedTestPaper;
  const grid = questionTextLayout ? 'questions' : columnsPerPage;
  const printLanguage = group?.translation?.language;
  const printWords = useMemo(
    () => paperPrintWords(printLanguage),
    [printLanguage]
  );
  const stimuliSets = useMemo((): SheetStimuliSet[] | null => {
    if (!questionTextLayout || testStimulusFiles.loading) return null;
    const supportPages = group?.supports?.length
      ? paginateStimuli(
          group.supports.map((sup) => ({
            title: 'Supports',
            item: { kind: 'text' as const, title: sup.title, text: sup.body },
          })),
          blockMeasure,
          printWords
        )
      : [];
    const setOf = (
      entries: readonly PaperSheetEntry[],
      slots: readonly PaperSheetEntry[]
    ): SheetStimuliSet => {
      const plan = planSheetStimuli(
        entries.map((e) => ({ questionId: e.questionId, row: e.label })),
        questionsById,
        quizStimuli,
        testStimulusFiles.files,
        blockMeasure,
        printWords
      );
      return {
        entries,
        mapIds: slots.map((e) => e.questionId),
        slots,
        plan: {
          ...plan,
          resourcePages: [...plan.resourcePages, ...supportPages],
        },
      };
    };
    if (versionPlan) {
      const template = versionPlan.template.entries;
      return versionPlan.versions.map((v) =>
        setOf(v.analysis.entries, template)
      );
    }
    return [setOf(analysis.entries, analysis.entries)];
  }, [
    questionTextLayout,
    testStimulusFiles.loading,
    testStimulusFiles.files,
    versionPlan,
    analysis.entries,
    questionsById,
    quizStimuli,
    blockMeasure,
    printWords,
    group,
  ]);
  const stimuliLayout = useMemo(
    () => (stimuliSets ? layoutSheetStimuli(stimuliSets, promptIds) : null),
    [stimuliSets, promptIds]
  );
  const sectionHeadings = useMemo(
    (): Record<string, SheetStimulusBlock> =>
      questionTextLayout ? sectionHeads : {},
    [questionTextLayout, sectionHeads]
  );
  const headingMm = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(sectionHeadings).map(([id, b]) => [id, b.heightMm])
      ),
    [sectionHeadings]
  );
  const sheetPromptIds = useMemo(
    () => new Set([...promptIds, ...(stimuliLayout?.promptIds ?? [])]),
    [stimuliLayout, promptIds]
  );
  const sheetPromptRows = useMemo(
    () =>
      stimuliLayout && stimuliSets
        ? {
            ...promptRows,
            ...blockPromptRows(
              stimuliLayout,
              stimuliSets,
              questionsById,
              !!versionPlan
            ),
          }
        : promptRows,
    [stimuliLayout, stimuliSets, promptRows, questionsById, versionPlan]
  );
  const sheetPromptsFor = (
    setIndex: number,
    textOf: (mapId: string) => string | undefined
  ): Record<string, PaperPromptPage> =>
    Object.fromEntries(
      [...sheetPromptIds].flatMap((id) => {
        const text = textOf(id);
        if (text === undefined) return [];
        const block = stimuliLayout?.sets[setIndex]?.prompts[id];
        return [[id, { text, stimuli: [], ...(block ? { block } : {}) }]];
      })
    );
  const groupTextsWithWords = (
    texts: Record<string, PaperGroupText>
  ): Record<string, PaperGroupText> =>
    Object.fromEntries(
      Object.entries(texts).map(([id, t]) => {
        const tr = group?.translation?.questions[id];
        const stimulus = stimuliLayout?.sets[0]?.rows.get(id);
        return [
          id,
          {
            ...t,
            ...(tr?.text?.trim() ? { text: tr.text } : {}),
            options: t.options.map((o) => tr?.choices?.[o] ?? o),
            ...(t.terms
              ? { terms: t.terms.map((term) => tr?.terms?.[term] ?? term) }
              : {}),
            ...(stimulus ? { stimulus } : {}),
          },
        ];
      })
    );
  const writtenTextsOf = (a: typeof analysis): Record<string, string> =>
    answersOnly
      ? {}
      : Object.fromEntries(
          a.written.flatMap((w) => {
            const q = questionsById.get(w.questionId);
            const text = q?.type === 'FIB' ? letteredBlanks(q.text) : q?.text;
            return text && !sheetPromptIds.has(w.questionId)
              ? [[w.questionId, text]]
              : [];
          })
        );
  const stemLines = useMemo(() => {
    if (!questionTextLayout) return undefined;
    const measure = browserStemMeasure();
    return versionPlan
      ? versionStemLines(versionPlan, (qs) => stemLinesById(qs, measure) ?? {})
      : stemLinesById(lettered, measure);
  }, [questionTextLayout, lettered, versionPlan]);
  const blankTermMm = useMemo(() => {
    if (!questionTextLayout) return undefined;
    const width = browserStemMeasure()?.(blankWords.blankTerm('a'));
    return width ? Math.max(width + 3, 10) : undefined;
  }, [questionTextLayout, blankWords]);
  const planPages = useCallback(
    (entries: readonly PaperSheetEntry[]): PlanPaperPagesResult =>
      planPaperPages({
        entries,
        grid,
        stems: true,
        choiceCount,
        ...(blankTermMm ? { blankTermMm } : {}),
        ...(stemLines ? { stemLines } : {}),
        ...(Object.keys(sheetPromptRows).length > 0
          ? { promptRows: sheetPromptRows }
          : {}),
        ...(stimuliLayout && Object.keys(stimuliLayout.stimulusMm).length > 0
          ? { stimulusMm: stimuliLayout.stimulusMm }
          : {}),
        ...(Object.keys(headingMm).length > 0 ? { headingMm } : {}),
        ...(analysis.rubrics.length > 0
          ? { rubrics: paperRubricInputs(analysis) }
          : {}),
      }),
    [
      grid,
      choiceCount,
      blankTermMm,
      stemLines,
      sheetPromptRows,
      stimuliLayout,
      headingMm,
      analysis,
    ]
  );
  const pagePlan = useMemo((): PlanPaperPagesResult | null => {
    if (
      writtenCount === 0 &&
      !questionTextLayout &&
      !versionPlan &&
      analysis.groups.length === 0 &&
      !group?.servedQuestionIds
    )
      return null;
    return planPages(analysis.entries);
  }, [
    writtenCount,
    questionTextLayout,
    versionPlan,
    group?.servedQuestionIds,
    planPages,
    analysis.entries,
    analysis.groups.length,
  ]);
  const tooManyPages = pagePlan?.ok === false;
  const boxImages = useMemo(() => {
    const entries = versionPlan
      ? versionPlan.versions.flatMap((v) => v.analysis.entries)
      : analysis.entries;
    const out = new Map<string, PaperSheetStimulus>();
    for (const e of entries) {
      if (e.kind !== 'written' || e.style !== 'image') continue;
      const image = questionsById.get(e.questionId)?.paperBoxImage;
      if (image) out.set(e.questionId, image);
    }
    return out;
  }, [versionPlan, analysis.entries, questionsById]);
  const boxImageStimuli = useMemo(() => [...boxImages.values()], [boxImages]);
  const imageStimuli = useMemo(() => {
    const prompts = promptSets.flatMap((p) =>
      Object.values(p).flatMap((x) => x.stimuli)
    );
    const seen = new Set(sheetStimuli.map((s) => s.id));
    return [
      ...sheetStimuli,
      ...[...prompts, ...boxImageStimuli].filter(
        (s) => !seen.has(s.id) && !!seen.add(s.id)
      ),
    ];
  }, [sheetStimuli, promptSets, boxImageStimuli]);
  const sheetImages = usePaperSheetStimulusImages(imageStimuli);
  const sharing = usePaperSheetImageSharing(sheetStimuli, inPlcGroup);
  const [sharingAnswered, setSharingAnswered] = useState(false);
  const [sharingBusy, setSharingBusy] = useState(false);
  const [askingToShare, setAskingToShare] = useState(false);
  const [pdfPageDraft, setPdfPageDraft] = useState('1');
  const [pdfPick, setPdfPick] = useState<{
    file: File;
    pages: PdfPages;
  } | null>(null);
  const sheetStimuliChanged =
    JSON.stringify(sheetStimuli) !==
    JSON.stringify(quiz.paperSheetStimuli ?? []);
  const { boxSizes: changedBoxSizes, boxStyles: changedBoxStyles } =
    changedPaperBoxSetup(savedQuiz.questions, boxSizes, boxStyles);
  const boxSizesChanged = Object.keys(changedBoxSizes).length > 0;
  const boxStylesChanged = Object.keys(changedBoxStyles).length > 0;
  const writtenRows = useMemo(() => {
    const plans = versionPlan
      ? versionPlan.versions.flatMap((v) => v.analysis.written)
      : analysis.written;
    const seen = new Set<string>();
    return plans.flatMap((w) => {
      const q = questionsById.get(w.questionId);
      if (!q || q.type === 'FIB' || seen.has(w.questionId)) return [];
      seen.add(w.questionId);
      return [
        {
          questionId: w.questionId,
          label: versionPlan ? null : w.label,
          text: plainPromptText(q.text),
          size: w.size,
          style: paperBoxStyleOf(q),
          image: q.paperBoxImage,
        },
      ];
    });
  }, [versionPlan, analysis.written, questionsById]);
  const quizImageStimuli = useMemo(
    () => (quiz.stimuli ?? []).filter((s) => s.type === 'image'),
    [quiz.stimuli]
  );
  const quizBoxImages = useMemo(
    () => paperBoxImageChoices(quiz.stimuli ?? []),
    [quiz.stimuli]
  );
  const boxImageInput = useRef<HTMLInputElement>(null);
  const [boxImageFor, setBoxImageFor] = useState<string | null>(null);
  const openBoxImageUpload = (questionId: string) => {
    setBoxImageFor(questionId);
    boxImageInput.current?.click();
  };
  const pickBoxStyle = (
    row: { questionId: string; image?: PaperSheetStimulus },
    style: PaperBoxStyle
  ) => {
    if (style !== 'image') {
      setBoxStyles((prev) => ({ ...prev, [row.questionId]: { style } }));
      return;
    }
    const image = row.image ?? quizBoxImages[0];
    if (image)
      setBoxStyles((prev) => ({
        ...prev,
        [row.questionId]: { style, image },
      }));
    else openBoxImageUpload(row.questionId);
  };

  const uploadToDrive = useCallback(
    async (
      blob: Blob,
      fileName: string,
      label: string,
      size: { widthPx: number; heightPx: number } | null
    ): Promise<PaperSheetStimulus | null> => {
      if (!driveService) {
        onError('Connect Google Drive to add an image to the response sheet.');
        return null;
      }
      const driveFile = await uploadDriveAsset(driveService, {
        blob,
        name: `sheet-${Date.now()}-${fileName.replace(/[^\w.-]+/g, '_')}`,
        folder: SHEET_IMAGE_FOLDER,
        audience: 'private',
      });
      return {
        id: crypto.randomUUID(),
        label,
        source: 'image',
        driveFileId: driveFile.id,
        ...(size ?? {}),
      };
    },
    [driveService, onError]
  );

  const uploadSheetImage = useCallback(
    async (file: File): Promise<PaperSheetStimulus | null> => {
      const pdf = isPdf(file);
      if (!pdf && !file.type.startsWith('image/')) {
        onError(`"${file.name}" is not an image or a PDF.`);
        return null;
      }
      if (file.size > MAX_SHEET_IMAGE_BYTES) {
        onError(
          `"${file.name}" is too large (max ${MAX_SHEET_IMAGE_BYTES / 1024 / 1024}MB).`
        );
        return null;
      }
      if (!driveService) {
        onError('Connect Google Drive to add an image to the response sheet.');
        return null;
      }
      setStimulusBusy(true);
      try {
        if (pdf) {
          const pages = await openPdfPages(file);
          setPdfPageDraft('1');
          setPdfPick({ file, pages });
          return null;
        }
        return await uploadToDrive(
          file,
          file.name,
          file.name,
          await imagePixelSize(file)
        );
      } catch (err) {
        onError(
          err instanceof Error ? err.message : 'Could not upload that image.'
        );
        return null;
      } finally {
        setStimulusBusy(false);
      }
    },
    [driveService, onError, uploadToDrive]
  );

  const uploadBoxImage = async (file: File) => {
    const questionId = boxImageFor;
    if (!questionId) return;
    if (!file.type.startsWith('image/')) {
      onError(`"${file.name}" is not an image.`);
      return;
    }
    if (file.size > MAX_SHEET_IMAGE_BYTES) {
      onError(
        `"${file.name}" is too large (max ${MAX_SHEET_IMAGE_BYTES / 1024 / 1024}MB).`
      );
      return;
    }
    try {
      const image = await uploadToDrive(
        file,
        file.name,
        file.name,
        await imagePixelSize(file)
      );
      if (image)
        setBoxStyles((prev) => ({
          ...prev,
          [questionId]: { style: 'image', image },
        }));
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Could not upload that image.'
      );
    }
  };

  const studentSheetCount = selectionsForPrint.reduce(
    (n, s) => n + s.students.length,
    0
  );
  const versionsDealt = !versionPlan
    ? 1
    : Math.min(
        versionPlan.versions.length,
        versionPlan.dealBySheet
          ? studentSheetCount + spareCount
          : Math.max(
              spareCount,
              ...selectionsForPrint.map((x) => x.students.length)
            )
      );
  const sheetCount = studentSheetCount + spareCount;
  const pagesPerSheet = pagePlan
    ? pagePlan.ok
      ? pagePlan.pageMaps.length
      : pagePlan.pageCount
    : pageCountForQuestions(questionCount, grid);
  const firstStimuli = stimuliLayout?.sets[0];
  const stimulusPagesPerSheet = firstStimuli
    ? (stimuliSets?.[0]?.plan.resourcePages.length ?? 0) +
      Object.values(firstStimuli.pagesBefore).reduce((n, p) => n + p.length, 0)
    : 0;
  const printedPages = sheetCount * (pagesPerSheet + stimulusPagesPerSheet);
  const stimuliLoading =
    testStimulusFiles.loading || (questionTextLayout && !stimuliLayout);
  const onlyModified = sheetCount === 0 && modifiedPicks.length > 0;
  const canPrint =
    (sheetCount > 0 || onlyModified) &&
    questionCount + writtenCount > 0 &&
    analysis.writtenRefusals.length === 0 &&
    !tooManyPages &&
    !printing &&
    !stimulusBusy &&
    !sheetImages.loading &&
    !stimuliLoading &&
    !sharing.checking;

  const sharingStepShown =
    !!assign && isSharingStepAvailable(assign.plcs, 'work');
  const needsPlc =
    !!assign && sharingStepShown && sharingNeedsPlc(sharingValue, assign.plcs);

  const testPaperJobFor = (batch: PaperBatch): PaperTestJob => {
    const byMap = !!batch.pageMaps;
    const questionsOf = (a: PaperQuizAnalysis) => {
      const printed = byMap
        ? a.entries.map((e) => ({
            questionId: e.questionId,
            row: e.label,
            written: e.kind === 'written',
            group: e.kind === 'mc' ? e.group : undefined,
          }))
        : a.rows.map((r) => ({
            questionId: r.questionId,
            row: r.row,
            written: false,
            group: undefined,
          }));
      const printedIds = printed.map((r) => r.questionId);
      const headed = new Set<string>();
      const placed = attachPaperTestStimuli(
        printed,
        questionsById,
        quizStimuli,
        testStimulusFiles.files
      );
      const questions = printed.flatMap((r) => {
        const q = questionsById.get(r.questionId);
        if (!q) return [];
        const choices = r.written
          ? []
          : (batch.choiceOrder?.[q.id] ?? [
              q.correctAnswer,
              ...(q.incorrectAnswers ?? []),
            ]);
        const section = sectionOfQuestion(sections, q.id);
        const heading =
          section && !headed.has(section.id)
            ? {
                title: section.title,
                ...(section.directions
                  ? { directions: section.directions }
                  : {}),
                ...(chooseLineFor(section, printedIds)
                  ? {
                      chooseLine:
                        chooseLineFor(section, printedIds) ?? undefined,
                    }
                  : {}),
              }
            : undefined;
        if (section) headed.add(section.id);
        const tr = group?.translation?.questions[q.id];
        const text = tr?.text ?? q.text;
        const englishTerms =
          r.group === 'match'
            ? matchingPairs(q.correctAnswer).map(([left]) => left)
            : undefined;
        return [
          {
            row: r.row,
            text: q.type === 'FIB' ? letteredBlanks(text) : text,
            choices: tr?.choices
              ? choices.map((c) => tr.choices?.[c] ?? c)
              : choices,
            ...(r.group
              ? {
                  group: r.group,
                  ...(englishTerms
                    ? {
                        terms: englishTerms.map(
                          (left) => tr?.terms?.[left] ?? left
                        ),
                      }
                    : r.group === 'blank'
                      ? {
                          terms: paperBlankLetters(q),
                          ...partChoicesFor(q),
                        }
                      : {}),
                  ...groupPictureFields(q, choices, englishTerms),
                }
              : choicePictureFields(q, choices)),
            ...(r.written ? { written: true } : {}),
            ...(heading ? { section: heading } : {}),
            ...placed.questions.get(q.id),
          },
        ];
      });
      return { questions, resources: placed.resources };
    };
    return versionPlan
      ? {
          quizTitle: group?.translation?.title ?? quiz.title,
          ...(printLanguage ? { language: printLanguage } : {}),
          questions: [],
          versions: versionPlan.versions.map((v) => ({
            label: v.label,
            ...questionsOf(v.analysis),
          })),
          ...(group?.supports?.length ? { supports: group.supports } : {}),
        }
      : {
          quizTitle: group?.translation?.title ?? quiz.title,
          ...(printLanguage ? { language: printLanguage } : {}),
          ...questionsOf(analysis),
          ...(group?.supports?.length ? { supports: group.supports } : {}),
        };
  };

  const jobFor = (
    batch: PaperBatch,
    sheets: ReturnType<typeof planPaperBatch>['sheets'],
    quizTitle: string
  ): PaperPrintJob => {
    const testCopies =
      !stimuliLayout && !answersOnly
        ? paperTestPacketCopies(testPaperJobFor(batch))
        : null;
    return {
      batchId: batch.id,
      quizTitle,
      ...(printLanguage ? { language: printLanguage } : {}),
      ...(testCopies
        ? {
            testPaper: testCopies[0],
            testPaperStyles: PAPER_TEST_PACKET_STYLES,
          }
        : {}),
      questionCount: batch.questionCount,
      choiceCount: batch.choiceCount,
      ...(batch.columnsPerPage || batch.sheetLayout
        ? { columnsPerPage: paperGridOf(batch) }
        : {}),
      ...(batch.sheetLayout === 'questions'
        ? {
            questionTexts: rowSlots.map((id) => {
              const q = id ? questionsById.get(id) : undefined;
              if (!q) return { text: '', choices: [] };
              const english = batch.choiceOrder?.[q.id] ?? [];
              const tr = group?.translation?.questions[q.id];
              const stimulus = stimuliLayout?.sets[0]?.rows.get(q.id);
              return {
                text: plainPromptText(
                  tr?.text?.trim() ? tr.text : promptLabel(q)
                ),
                choices: english.map((c) => tr?.choices?.[c] ?? c),
                ...choicePictureFields(q, english),
                ...(stimulus ? { stimulus } : {}),
              };
            }),
          }
        : {}),
      ...(analysis.rows.some((r) => r.sourceLabel)
        ? {
            rowLabels: rowSlots.map((id) =>
              id
                ? analysis.rows.find((r) => r.questionId === id)?.sourceLabel
                : undefined
            ),
          }
        : {}),
      ...(analysis.groups.length > 0 && !versionPlan
        ? {
            groupTexts: groupTextsWithWords(
              groupTextsFor(analysis, questionsById, batch.choiceOrder ?? {})
            ),
          }
        : {}),
      ...(batch.pageMaps
        ? {
            pageMaps: batch.pageMaps,
            writtenTexts: writtenTextsOf(analysis),
            blankAnswers: blankAnswersOf(analysis),
            ...rubricsJobField(batch.pageMaps, (id) =>
              rubricOfQuestion(questionsById.get(id))
            ),
            ...(boxImages.size > 0
              ? {
                  writtenImages: Object.fromEntries(
                    [...boxImages].flatMap(([id, image]) => {
                      const src = sheetImages.src[image.id];
                      return src ? [[id, src]] : [];
                    })
                  ),
                }
              : {}),
            ...(stimuliLayout
              ? {
                  ...(sheetPromptIds.size > 0
                    ? {
                        prompts: sheetPromptsFor(
                          0,
                          (id) => questionsById.get(id)?.text
                        ),
                      }
                    : {}),
                  stimulusBlocks: stimuliLayout.sets[0]?.written ?? {},
                  pagesBefore: stimuliLayout.sets[0]?.pagesBefore ?? {},
                  resourcePages: stimuliSets?.[0]?.plan.resourcePages ?? [],
                  ...(Object.keys(sectionHeadings).length > 0
                    ? { sectionHeadings }
                    : {}),
                }
              : promptIds.size > 0
                ? { prompts: promptPages }
                : {}),
          }
        : {}),
      ...(versionPlan
        ? {
            versions: printVersionsFor(
              versionPlan,
              batch.choiceOrder ?? {},
              batch.sheetLayout === 'questions'
            ).map((v, k) => {
              if (answersOnly) return { ...v, writtenTexts: {}, prompts: {} };
              const forSet = stimuliLayout?.sets[k];
              const set = stimuliSets?.[k];
              if (!forSet || !set)
                return testCopies?.[k] ? { ...v, testPaper: testCopies[k] } : v;
              const actual = new Map(
                set.mapIds.map((id, i) => [id, set.entries[i]?.questionId])
              );
              const slots = sheetRowSlots(versionPlan.versions[k].analysis);
              return {
                ...v,
                ...(v.questionTexts
                  ? {
                      questionTexts: v.questionTexts.map((qt, r) => {
                        const stimulus = forSet.rows.get(slots[r] ?? '');
                        return stimulus ? { ...qt, stimulus } : qt;
                      }),
                    }
                  : {}),
                ...(v.groupTexts
                  ? {
                      groupTexts: Object.fromEntries(
                        Object.entries(v.groupTexts).map(([at, t]) => {
                          const stimulus = forSet.rows.get(
                            actual.get(at) ?? ''
                          );
                          return [at, stimulus ? { ...t, stimulus } : t];
                        })
                      ),
                    }
                  : {}),
                prompts: sheetPromptsFor(k, (id) => {
                  const qid = actual.get(id);
                  return qid ? questionsById.get(qid)?.text : undefined;
                }),
                stimulusBlocks: forSet.written,
                pagesBefore: forSet.pagesBefore,
                resourcePages: set.plan.resourcePages,
              };
            }),
          }
        : {}),
      ...(imageStimuli.length > sheetStimuli.length
        ? { stimulusImageSrc: sheetImages.src }
        : {}),
      ...(sheetStimuli.length > 0
        ? {
            sheetStimuli,
            stimulusImageSrc: sheetImages.src,
          }
        : {}),
      sheets,
    };
  };

  const previewFirst = selectionsForPrint[0];
  const previewPages = useMemo((): PaperPreviewPage[] | null => {
    if (questionCount + writtenCount === 0) return null;
    if (pagePlan && !pagePlan.ok) return null;
    if (stimuliLoading || sheetImages.loading) return null;
    if (!previewFirst && spareCount === 0) return null;
    try {
      const { batch, sheets } = planPaperBatch({
        batchId: 'preview',
        quizId: quiz.id,
        selections: previewFirst
          ? [
              {
                roster: previewFirst.roster,
                students: [previewFirst.students[0]],
              },
            ]
          : [],
        questionCount,
        choiceCount,
        spareCount: previewFirst ? 0 : 1,
        includeKeySheet: false,
        questions: versionPlan ? versionSheetQuestions(versionPlan) : lettered,
        ...(columnsPerPage === 1 ? { columnsPerPage: 1 as const } : {}),
        ...(questionTextLayout ? { sheetLayout: 'questions' as const } : {}),
        ...(answersOnly ? { answersOnly: true as const } : {}),
        ...(blankChoices ? { blankChoices: true as const } : {}),
        ...(pagePlan?.ok ? { pageMaps: pagePlan.pageMaps } : {}),
        ...(versionPlan
          ? {
              versions: versionPlan.records,
              ...(versionPlan.dealBySheet ? { dealBySheet: true } : {}),
            }
          : {}),
        createdAt: 0,
      });
      return buildPaperSheetsPreviewPages(jobFor(batch, sheets, quiz.title));
    } catch {
      return null;
    }
    // jobFor is rebuilt every render, so its inputs are listed instead.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    questionCount,
    writtenCount,
    pagePlan,
    stimuliLoading,
    sheetImages,
    previewFirst,
    spareCount,
    quiz,
    quizStimuli,
    testStimulusFiles.files,
    choiceCount,
    versionPlan,
    sheetQuestions,
    columnsPerPage,
    questionTextLayout,
    analysis,
    stimuliLayout,
    stimuliSets,
    imageStimuli,
    boxImages,
    group,
    promptIds,
    promptPages,
    sheetPromptIds,
    questionsById,
    printLanguage,
    blockMeasure,
    sheetStimuli,
    answersOnly,
  ]);

  const handlePrint = async () => {
    if (sheetImages.failed.length > 0) {
      onError(stimulusLoadErrorMessage(sheetImages.failed));
      return;
    }
    if (onlyModified) {
      onPrintModified?.(modifiedPicks);
      onClose();
      return;
    }
    setPrinting(true);
    try {
      const now = Date.now();
      let pageMaps: PaperPageMap[] | undefined;
      if (pagePlan) {
        const plan = planPages(analysis.entries);
        if (!plan.ok) {
          onError(tooManyPagesMessage(plan.pageCount));
          return;
        }
        pageMaps = plan.pageMaps;
      }

      const unassigned =
        assign && !committedRef.current?.assigned ? committedRef.current : null;
      const planned = planPaperBatch({
        batchId: unassigned?.batch.id ?? crypto.randomUUID(),
        quizId: quiz.id,
        selections: selectionsForPrint,
        questionCount,
        choiceCount,
        spareCount,
        includeKeySheet: false,
        questions: versionPlan ? versionSheetQuestions(versionPlan) : lettered,
        ...(columnsPerPage === 1 ? { columnsPerPage: 1 as const } : {}),
        ...(questionTextLayout ? { sheetLayout: 'questions' as const } : {}),
        ...(answersOnly ? { answersOnly: true as const } : {}),
        ...(blankChoices ? { blankChoices: true as const } : {}),
        ...(pageMaps ? { pageMaps } : {}),
        ...(pageMaps &&
        stimuliLayout &&
        Object.keys(stimuliLayout.stimulusMm).length > 0
          ? { stimulusMm: stimuliLayout.stimulusMm }
          : {}),
        ...(versionPlan
          ? {
              versions: versionPlan.records,
              ...(versionPlan.dealBySheet ? { dealBySheet: true } : {}),
            }
          : {}),
        createdAt: now,
      });
      const picks = JSON.stringify([
        selectionsForPrint.map((x) => [
          x.roster.id,
          x.students.map((st) => st.id),
        ]),
        spareCount,
        sheetStimuli,
        boxSizes,
        boxStyles,
        questionTextLayout,
        answersOnly,
      ]);
      const saved = assign ? committedRef.current : null;
      const committed =
        saved && (saved.assigned || saved.picks === picks) ? saved : null;
      const { batch, sheets } = committed ?? planned;
      let savedQuiz: QuizData | undefined;
      if (!committed) {
        if (
          onSavePrintSetup &&
          (sheetStimuliChanged || boxSizesChanged || boxStylesChanged)
        )
          savedQuiz = await onSavePrintSetup({
            stimuli: sheetStimuli,
            boxSizes: changedBoxSizes,
            boxStyles: changedBoxStyles,
          });
        await onSaveBatch(batch);
        if (assign)
          committedRef.current = { batch, sheets, assigned: false, picks };
      }
      if (assign && !committedRef.current?.assigned) {
        const printed = rosters.filter((r) => batch.rosterIds.includes(r.id));
        await assign.onCreateAssignment({
          batchId: batch.id,
          rosterIds: printed.map((r) => r.id),
          periodNames: printed.map((r) => r.name),
          sharing: sharingStepShown ? sharingValue : null,
          ...(savedQuiz ? { quiz: savedQuiz } : {}),
          ...(resolvedSetup && versionPlan ? { resolved: resolvedSetup } : {}),
        });
        committedRef.current = { batch, sheets, assigned: true, picks };
        setLockedFormCount(formCount);
      }
      if (modifiedPicks.length > 0 && !modifiedSentRef.current) {
        modifiedSentRef.current = true;
        onPrintModified?.(modifiedPicks);
      }
      print({
        ...jobFor(batch, sheets, quiz.title),
        onImagesReady: onClose,
      });
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Could not print response sheets.'
      );
    } finally {
      setPrinting(false);
    }
  };

  const handlePrintClick = () => {
    if (inPlcGroup && !sharingAnswered && sharing.unshared.length > 0) {
      setAskingToShare(true);
      return;
    }
    void handlePrint();
  };

  const answerSharing = async (share: boolean) => {
    if (share) {
      setSharingBusy(true);
      const failed = await sharing.share();
      setSharingBusy(false);
      if (failed.length > 0) {
        onError(
          `Could not share ${failed.map((s) => `"${s.label}"`).join(', ')} — your PLC will see an empty box there.`
        );
      }
    }
    setSharingAnswered(true);
    setAskingToShare(false);
    void handlePrint();
  };

  useEffect(() => {
    const pages = pdfPick?.pages;
    return () => pages?.close();
  }, [pdfPick]);

  const closePdfPick = () => setPdfPick(null);

  const addPdfPage = async (pageNumber: number) => {
    if (!pdfPick) return;
    const { file, pages } = pdfPick;
    setStimulusBusy(true);
    try {
      const rendered = await pages.render(pageNumber);
      const stimulus = await uploadToDrive(
        rendered.blob,
        pdfPageFileName(file.name, pageNumber),
        pdfPageLabel(file.name, pageNumber, pages.pageCount),
        { widthPx: rendered.widthPx, heightPx: rendered.heightPx }
      );
      if (stimulus) setSheetStimuli((prev) => [...prev, stimulus]);
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Could not read that PDF page.'
      );
    } finally {
      setStimulusBusy(false);
      closePdfPick();
    }
  };

  if (pdfPick) {
    const picked = Number(pdfPageDraft);
    const pdfPageNumber =
      Number.isInteger(picked) &&
      picked >= 1 &&
      picked <= pdfPick.pages.pageCount
        ? picked
        : null;
    return (
      <Modal
        isOpen
        onClose={() => {
          if (!stimulusBusy) closePdfPick();
        }}
        ariaLabel="Pick a page"
        maxWidth="max-w-md"
        footer={
          <div className="flex justify-end">
            <Button
              type="button"
              disabled={stimulusBusy}
              onClick={closePdfPick}
              {...tourTypeAttr('quiz-print.pdf-page-cancel', 'quiz')}
              variant="quiet"
              textCase="sentence"
            >
              Cancel
            </Button>
          </div>
        }
      >
        <div className="space-y-3 px-6 pb-4">
          <h2 className="text-base font-semibold text-slate-800">
            Which page goes on the sheet?
          </h2>
          <p className="text-sm text-slate-700">
            {pdfPick.file.name} has {pdfPick.pages.pageCount} page
            {pdfPick.pages.pageCount === 1 ? '' : 's'}.
          </p>
          <div className="flex items-center gap-2">
            <input
              type="number"
              aria-label="Page number"
              {...tourTypeAttr('quiz-print.pdf-page-number', 'quiz')}
              min={1}
              max={pdfPick.pages.pageCount}
              value={pdfPageDraft}
              disabled={stimulusBusy}
              onChange={(e) => setPdfPageDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || pdfPageNumber === null) return;
                e.preventDefault();
                void addPdfPage(pdfPageNumber);
              }}
              className="w-24 rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
            />
            <Button
              type="button"
              disabled={stimulusBusy || pdfPageNumber === null}
              {...tourTypeAttr('quiz-print.pdf-page-add', 'quiz')}
              onClick={() => {
                if (pdfPageNumber !== null) void addPdfPage(pdfPageNumber);
              }}
              textCase="sentence"
            >
              Add page
            </Button>
          </div>
        </div>
      </Modal>
    );
  }

  if (askingToShare) {
    return (
      <Modal
        isOpen
        onClose={() => setAskingToShare(false)}
        ariaLabel="Share these images with your PLC"
        maxWidth="max-w-md"
        footer={
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              disabled={sharingBusy}
              onClick={() => void answerSharing(false)}
              {...tourTypeAttr('quiz-print.share-print-only', 'quiz')}
              variant="quiet"
              textCase="sentence"
            >
              Print without sharing
            </Button>
            <Button
              type="button"
              disabled={sharingBusy}
              onClick={() => void answerSharing(true)}
              {...tourTypeAttr('quiz-print.share-and-print', 'quiz')}
              textCase="sentence"
            >
              <Share2 className="h-4 w-4" />
              {sharingBusy ? 'Sharing…' : 'Share and print'}
            </Button>
          </div>
        }
      >
        <div className="space-y-3 px-6 pb-4">
          <h2 className="text-base font-semibold text-slate-800">
            Share these images with your PLC?
          </h2>
          <p className="text-sm text-slate-700">
            {shareSheetImagesPrompt(sharing.unshared)}
          </p>
          <p className="text-sm text-slate-700">
            Anyone with the link can open them, so teammates can print your
            test.
          </p>
        </div>
      </Modal>
    );
  }

  const groupStudentNames = group
    ? selectionsForPrint.flatMap(({ students }) => students.map(lastFirst))
    : [];

  const nothingPicked = copiesChoiceOn
    ? blankOn
      ? 'Enter how many blank copies to print.'
      : studentsOn
        ? 'Select at least one student.'
        : 'Turn on blank copies or specific students.'
    : copiesMode
      ? 'Select students or add blank copies.'
      : 'Pick at least one student or spare sheet.';
  const footerMessage = tooManyPages
    ? tooManyPagesMessage(pagesPerSheet)
    : sheetCount === 0
      ? nothingPicked
      : stimuliLoading
        ? 'Loading stimuli.'
        : null;

  const exclusionReasons = [
    ...new Set(analysis.exclusions.map((ex) => EXCLUSION_REASONS[ex.reason])),
  ];

  const spareInputField = (
    <input
      id="paper-spares"
      type="number"
      min={0}
      max={maxSpares}
      {...tourTypeAttr('quiz-print.spare-count', 'quiz')}
      value={spareInput}
      onChange={(e) =>
        setSpareCount(
          Math.max(0, Math.min(maxSpares, Number(e.target.value) || 0))
        )
      }
      className="w-20 rounded-lg border border-slate-200 px-3 py-1.5 text-sm"
    />
  );
  const studentTree = (
    <div>
      <PrintStudentTree
        nodes={copyTree}
        students={copyTreeStudents}
        selected={studentPicks}
        onChange={setCopyPicks}
      />
      {modifiedPicks.length > 0 && (
        <p className="mt-1 text-xs text-slate-600">{MODIFIED_NEXT}</p>
      )}
    </div>
  );

  const setupBody = (
    <div className={assign ? 'space-y-4' : 'space-y-4 px-5 pb-5 pt-4'}>
      {analysis.exclusions.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-amber-900">
                {analysis.exclusions.length} question
                {analysis.exclusions.length === 1 ? '' : 's'} will not be on the
                sheet
              </p>
              {exclusionReasons.map((line) => (
                <p key={line} className="mt-1 text-xs text-amber-800">
                  {line}
                </p>
              ))}
              <ul className="mt-2 space-y-0.5 text-xs text-amber-800">
                {analysis.exclusions.slice(0, 5).map((ex, i) => (
                  <li key={i} className="truncate">
                    • {ex.label}
                  </li>
                ))}
                {analysis.exclusions.length > 5 && (
                  <li>• and {analysis.exclusions.length - 5} more</li>
                )}
              </ul>
            </div>
          </div>
        </div>
      )}

      {analysis.writtenRefusals.length > 0 && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-brand-red-primary" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-red-900">
                Written questions can&apos;t be in a choose section on paper
              </p>
              <ul className="mt-2 space-y-0.5 text-xs text-red-800">
                {analysis.writtenRefusals.map((ex, i) => (
                  <li key={i} className="truncate">
                    • {ex.label}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {switchesOn ? (
        <div className="divide-y divide-slate-100">
          <ToggleRow
            label="Include question text"
            checked={!answersOnly}
            disabled={lockedFormCount !== null}
            onChange={(v) => {
              if (lockedFormCount === null) setAnswersOnly(!v);
            }}
            anchor={tourTypeAttr('quiz-print.print-what', 'quiz')}
            className="py-2"
            labelClassName={SWITCH_LABEL}
          />
          {copiesChoiceOn && (
            <>
              <div className="py-2">
                <ToggleRow
                  label="Print blank copies"
                  checked={blankOn}
                  onChange={setBlankOn}
                  anchor={tourTypeAttr('quiz-print.blank-copies', 'quiz')}
                  labelClassName={SWITCH_LABEL}
                />
                {blankOn && (
                  <div className="mt-2 flex items-center justify-between gap-3 pl-6">
                    <label
                      htmlFor="paper-spares"
                      className="text-sm text-slate-700"
                    >
                      Number of copies
                    </label>
                    {spareInputField}
                  </div>
                )}
              </div>
              <div className="py-2">
                <ToggleRow
                  label="Print for specific students"
                  checked={studentsOn}
                  onChange={setStudentsOn}
                  anchor={tourTypeAttr('quiz-print.specific-students', 'quiz')}
                  labelClassName={SWITCH_LABEL}
                />
                {studentsOn && (pickable?.length ?? 0) > 0 && (
                  <div className="mt-2 pl-6">{studentTree}</div>
                )}
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          <SectionLabel as="span" size="xs" tracking="wider" block={false}>
            Print
          </SectionLabel>
          <SegmentedControl
            role="radiogroup"
            ariaLabel="Print"
            fullWidth
            value={answersOnly ? 'sheet' : 'test'}
            onChange={(v) => {
              if (lockedFormCount === null) setAnswersOnly(v === 'sheet');
            }}
            anchor={tourTypeAttr('quiz-print.print-what', 'quiz')}
            options={[
              { value: 'test', label: 'Questions & Responses' },
              { value: 'sheet', label: 'Responses only' },
            ]}
          />
        </div>
      )}

      {!switchesOn && (
        <div
          className={`grid gap-3 ${showChoiceCount ? 'grid-cols-2' : 'grid-cols-1'}`}
        >
          <label className="block">
            <SectionLabel as="span" size="xs" tracking="wider" block={false}>
              Questions
            </SectionLabel>
            <p className="mt-1 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
              {questionCount + writtenCount} from this quiz
            </p>
          </label>

          {showChoiceCount && (
            <label className="block">
              <SectionLabel as="span" size="xs" tracking="wider" block={false}>
                Choices per question
              </SectionLabel>
              <p className="mt-1 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
                {choiceCount} (A–{'ABCDE'[choiceCount - 1]})
              </p>
            </label>
          )}
        </div>
      )}

      {writtenOn && writtenRows.length > 0 && (
        <div>
          <SectionLabel as="p" size="xs" tracking="wider" space="none">
            Written answers
          </SectionLabel>
          <ul className="mt-1 divide-y divide-slate-100">
            {writtenRows.map((row) => (
              <WrittenBoxRow
                key={row.questionId}
                label={row.label}
                text={row.text || 'Untitled question'}
              >
                <BoxSizeSelect
                  maxPages={PAPER_MAX_BOX_PAGES}
                  size={row.size}
                  onChange={(size) =>
                    setBoxSizes((prev) => ({
                      ...prev,
                      [row.questionId]: size,
                    }))
                  }
                  ariaLabel={`${row.label ? `Question ${row.label}` : row.text} box size`}
                  tour={printBoxTour(row.label ?? row.questionId)}
                />
                <BoxStyleSelect
                  style={row.style}
                  onChange={(style) => pickBoxStyle(row, style)}
                  ariaLabel={`${row.label ? `Question ${row.label}` : row.text} answer style`}
                  tour={printBoxTour(row.label ?? row.questionId)}
                />
                {row.style === 'image' && (
                  <BoxImageSelect
                    image={row.image}
                    quizImages={quizBoxImages}
                    onPick={(image) =>
                      setBoxStyles((prev) => ({
                        ...prev,
                        [row.questionId]: { style: 'image', image },
                      }))
                    }
                    onUpload={() => openBoxImageUpload(row.questionId)}
                    ariaLabel={`${row.label ? `Question ${row.label}` : row.text} image`}
                    tour={printBoxTour(row.label ?? row.questionId)}
                  />
                )}
              </WrittenBoxRow>
            ))}
          </ul>
          {/* no-tour-anchor: hidden file input, opened from the image menu */}
          <input
            ref={boxImageInput}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void uploadBoxImage(file);
            }}
          />
        </div>
      )}

      {analysis.shortRows.length > 0 && !questionTextLayout && (
        <p className="text-xs text-slate-500">
          Question{analysis.shortRows.length === 1 ? ' ' : 's '}
          {analysis.shortRows.join(', ')}{' '}
          {analysis.shortRows.length === 1 ? 'has' : 'have'} fewer than{' '}
          {choiceCount} choices, so students leave the extra bubbles blank.
        </p>
      )}

      {pickable && pickable.length > 0 && !copiesChoiceOn && studentTree}

      {group && !group.blank && !pickable && (
        <div>
          <SectionLabel as="p" size="xs" tracking="wider" space="none">
            Who gets a sheet
          </SectionLabel>
          <StudentNameList
            names={groupStudentNames}
            aria-label="Who gets a sheet"
            className="mt-1 text-sm"
          />
        </div>
      )}

      {!copiesChoiceOn && (
        <div className="flex items-center justify-between gap-3">
          <label htmlFor="paper-spares" className="text-sm text-slate-700">
            {copiesMode ? (
              'Blank copies'
            ) : (
              <>
                Blank spare sheets
                <span className="ml-1 text-xs text-slate-500">
                  for walk-ins and make-ups
                </span>
              </>
            )}
          </label>
          {spareInputField}
        </div>
      )}

      {switchesOn && (
        <ToggleRow
          label="Add resources to the response sheet"
          checked={resourcesOn}
          onChange={setResourcesOn}
          anchor={tourTypeAttr('quiz-print.sheet-stimuli-toggle', 'quiz')}
          className="border-t border-slate-100 py-2"
          labelClassName={SWITCH_LABEL}
        />
      )}
      {(!switchesOn || resourcesOn) && (
        <PaperSheetStimuliSection
          bare={switchesOn}
          stimuli={sheetStimuliInput}
          onChange={setSheetStimuli}
          quizImageStimuli={quizImageStimuli}
          pageCount={pagesPerSheet}
          imageSrc={sheetImages.src}
          failed={sheetImages.failed}
          unshared={sharing.unshared}
          onUploadFile={uploadSheetImage}
          busy={stimulusBusy}
        />
      )}
    </div>
  );

  const previewEmptyText = tooManyPages
    ? tooManyPagesMessage(pagesPerSheet)
    : stimuliLoading || sheetImages.loading
      ? 'Loading the pages.'
      : onlyModified
        ? MODIFIED_NEXT
        : sheetCount === 0
          ? nothingPicked
          : 'Add a question to see the pages.';
  const previewPane = (
    <>
      <div className="flex items-center justify-between gap-3 px-5 pt-4">
        <div className="flex items-center gap-2">
          <SectionLabel as="p" size="xs" tracking="wider" space="none">
            Preview
          </SectionLabel>
          <Select
            aria-label="Preview size"
            value={String(previewZoom)}
            onChange={(value) => {
              const v = value;
              setPreviewZoom(
                v === 'page' || v === 'width'
                  ? v
                  : (Number(v) as Exclude<PaperPreviewZoom, 'page' | 'width'>)
              );
            }}
            anchor={tourTypeAttr('quiz-print.preview-zoom', 'quiz')}
            size="xs"
            className="w-auto"
          >
            <option value="page">Whole page</option>
            <option value="width">Page width</option>
            <option value="1">100%</option>
            <option value="1.5">150%</option>
            <option value="2">200%</option>
          </Select>
        </div>
        <p className="min-w-0 truncate text-xs text-slate-500">
          {previewFirst
            ? [
                previewFirst.students[0].lastName,
                previewFirst.students[0].firstName,
              ]
                .filter(Boolean)
                .join(', ')
            : 'Spare sheet'}
        </p>
      </div>
      <PaperPrintPreview
        pages={previewPages}
        loading={stimuliLoading || sheetImages.loading}
        emptyText={previewEmptyText}
        zoom={previewZoom}
        className="mt-1 flex-1"
      />
    </>
  );

  if (assign) {
    const steps: AssignStepDef[] = [
      {
        id: 'classes',
        title: getAssignStepTitle('classes', 'quiz', { kind: 'work' }),
        value: formatClassesValue(classes, rosters),
        body: (
          <div className="space-y-3">
            <ClassChecklist
              rosters={rosters}
              value={classes}
              onChange={setClasses}
            />
            <StudentPickMenu
              rosters={rosters.filter((r) => !r.loadError)}
              value={classes}
              onChange={setClasses}
              refFor={paperStudentRef}
            />
          </div>
        ),
      },
      {
        id: 'sheets',
        title: getAssignStepTitle('sheets', 'quiz', { kind: 'work' }),
        value: `${sheetCount} sheet${sheetCount === 1 ? '' : 's'}`,
        body: setupBody,
      },
      ...(sharingStepShown
        ? [
            {
              id: 'sharing' as const,
              title: getAssignStepTitle('sharing', 'quiz', { kind: 'work' }),
              value: needsPlc
                ? PICK_A_PLC
                : formatSharingValue(sharingValue, { plcs: assign.plcs }),
              body: (
                <SharingStep
                  value={sharingValue}
                  onChange={setSharingValue}
                  plcs={assign.plcs}
                />
              ),
            },
          ]
        : []),
    ];
    return (
      <AssignStepper
        isOpen
        onClose={onClose}
        title={quiz.title || 'Untitled paper test'}
        steps={steps}
        submitLabel="Assign and print"
        submitIcon={Printer}
        aside={previewPane}
        onSubmit={handlePrintClick}
        submitting={printing}
        disabled={!canPrint || needsPlc}
        disabledReason={needsPlc ? PICK_A_PLC : (footerMessage ?? undefined)}
      />
    );
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      ariaLabel="Print response sheets"
      maxWidth="max-w-6xl"
      className="h-[min(90dvh,52rem)] bg-white rounded-2xl shadow-2xl overflow-hidden"
      contentClassName=""
      customHeader={
        <div className="flex items-start justify-between gap-3 px-5 py-3.5 bg-emerald-700 text-white rounded-t-2xl">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/15 text-white">
              <Printer className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                {pickable ? 'Print paper copies' : 'Print response sheets'}
              </h2>
              <p className="mt-0.5 max-w-[24rem] truncate text-xs text-white/80">
                {[quiz.title || 'Untitled paper test', group?.label]
                  .filter(Boolean)
                  .join(' · ')}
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
            onClick={onClose}
            {...tourTypeAttr('quiz-print.close', 'quiz')}
          />
        </div>
      }
      footer={
        <div className="flex items-center justify-between gap-3">
          <p
            className={`text-xs ${tooManyPages ? 'text-brand-red-primary' : 'text-slate-600'}`}
          >
            {tooManyPages
              ? tooManyPagesMessage(pagesPerSheet)
              : onlyModified
                ? MODIFIED_NEXT
                : sheetCount === 0
                  ? nothingPicked
                  : `${sheetCount} sheet${sheetCount === 1 ? '' : 's'} · ${
                      printedPages
                    } page${printedPages === 1 ? '' : 's'}${
                      versionsDealt > 1 ? ` · ${versionsDealt} versions` : ''
                    }`}
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              onClick={onClose}
              {...tourTypeAttr('quiz-print.cancel', 'quiz')}
              variant="quiet"
              textCase="sentence"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handlePrintClick}
              {...tourTypeAttr('quiz-print.print', 'quiz')}
              disabled={!canPrint}
              textCase="sentence"
            >
              <Printer className="h-4 w-4" />
              {printing ? 'Preparing…' : 'Print'}
            </Button>
          </div>
        </div>
      }
    >
      <div className="flex h-full min-h-0 flex-col overflow-hidden md:flex-row">
        <div className="min-h-0 flex-1 overflow-y-auto md:w-2xl md:flex-none">
          {setupBody}
        </div>
        <div className="flex h-[40%] min-h-0 flex-col border-t border-slate-200 bg-slate-100 md:h-auto md:flex-1 md:border-l md:border-t-0">
          {previewPane}
        </div>
      </div>
    </Modal>
  );
};
