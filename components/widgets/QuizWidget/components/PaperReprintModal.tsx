// Print response sheets again for a Paper assignment: the same seats, so a lost sheet still imports as its student.

import { promptLabel } from '@/utils/quizPromptText';
import { plainPromptText } from '@/utils/promptMath';
import { choicePictureFields } from '@/utils/quizAnswerImages';
import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, Printer } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import {
  tourFieldAttr,
  tourTypeAttr,
  type TourAnchorAttrs,
} from '@/config/tourAnchors';
import { useAuth } from '@/context/useAuth';
import { usePaperSheetStimulusImages } from '@/hooks/usePaperSheetStimulusImages';
import type {
  ClassRoster,
  PaperBatch,
  QuizData,
  QuizStimulus,
  Student,
} from '@/types';
import { analyzePaperQuiz } from '@/utils/paperSheetPlan';
import { rubricOfQuestion, rubricsJobField } from '@/utils/paperRubricPage';
import { paperGridOf } from '@/utils/paperSheetLayout';
import { printPaperSheets } from '@/utils/paperSheetPrint';
import { stimulusLoadErrorMessage } from '@/utils/paperSheetStimulusImages';
import {
  groupTextsFor,
  promptAnalysis,
  promptPagesFor,
  promptQuestionIds,
  promptRowsFor,
  sheetRowSlots,
} from '@/utils/paperSheetVersions';
import {
  PAPER_HANDWRITTEN_FEATURE,
  letteredBlanks,
} from '@/utils/paperWritten';
import type { PrintedTranslation } from '@/utils/paperPrintedVersions';
import { writtenOnlyAnalysis } from '@/utils/paperWrittenHybrid';
import { usePaperTestStimulusFiles } from '@/hooks/usePaperTestStimulusFiles';
import { paperPrintWords } from '@/utils/paperPrintWords';
import { sheetSectionHeadings } from '@/utils/paperSheetSections';
import {
  browserBlockMeasure,
  estimateBlockMm,
  planSheetStimuli,
} from '@/utils/paperSheetStimulusBlocks';
import {
  blockPromptRows,
  layoutSheetStimuli,
  type SheetStimuliSet,
} from '@/utils/paperSheetStimuliLayout';
import {
  batchPrintedGroups,
  reprintBlocker,
  reprintPromptBlocker,
  reprintClasses,
  reprintSheets,
} from '@/utils/paperReprint';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { lastFirst } from '@/utils/studentName';
import { withPaperBlankStimuli } from '@/utils/paperBlankChoices';
import { SectionLabel } from '@/components/common/SectionLabel';

/** One saved stack and the quiz version it printed from. */
export interface ReprintStack {
  quiz: QuizData;
  batch: PaperBatch;
  /** A printed group's language, for the question text on its sheets. */
  translation?: PrintedTranslation;
}

/** What a header above the student list can read and change. */
export interface ReprintPicks {
  picked: ReadonlySet<string>;
  setPicked: (next: ReadonlySet<string>) => void;
  keysOf: (stackIndex: number) => string[];
}

interface ReprintDialogProps {
  stacks: readonly ReprintStack[];
  rosters: ClassRoster[];
  onClose: () => void;
  onError: (message: string) => void;
  /** Written answers on paper: the stack holds only written boxes, with no prompt pages or sheet stimuli. */
  writtenOnly?: boolean;
  /** Shown above the student list, e.g. the printed group checkboxes. */
  header?: (picks: ReprintPicks) => React.ReactNode;
  print?: typeof printPaperSheets;
}

export interface PaperReprintModalProps extends Omit<
  ReprintDialogProps,
  'stacks' | 'header'
> {
  quiz: QuizData;
  batch: PaperBatch;
}

const BLOCKED_MESSAGE = {
  versions: 'Sheets printed in versions can’t be printed again yet.',
  changed:
    'This quiz changed after these sheets printed, so they can’t be printed again.',
} as const;

const pickKey = (stackIndex: number, seat: number) => `${stackIndex}:${seat}`;

const studentName = (s: Student) => lastFirst(s);

export const PaperReprintModal: React.FC<PaperReprintModalProps> = ({
  quiz,
  batch,
  ...rest
}) => {
  const stacks = useMemo(() => [{ quiz, batch }], [quiz, batch]);
  return <PaperStacksReprintDialog stacks={stacks} {...rest} />;
};

/** One checkable row in the reprint list. */
export const ReprintCheckRow: React.FC<{
  label: string;
  detail?: string;
  checked: boolean;
  onToggle: () => void;
  anchor: TourAnchorAttrs;
  strong?: boolean;
}> = ({ label, detail, checked, onToggle, anchor, strong }) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={checked}
    aria-label={label}
    onClick={onToggle}
    {...anchor}
    className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm transition-colors [-webkit-tap-highlight-color:transparent] focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/40 touch:py-2.5 ${
      checked
        ? 'bg-brand-blue-lighter/50 text-brand-blue-dark'
        : 'text-slate-800 hover:bg-slate-50'
    } ${strong ? 'font-semibold' : ''}`}
  >
    <span
      aria-hidden
      className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border transition-colors ${
        checked
          ? 'border-brand-blue-primary bg-brand-blue-primary text-white'
          : 'border-slate-300 bg-white'
      }`}
    >
      {checked && <Check className="h-3 w-3" strokeWidth={3} />}
    </span>
    <span className="min-w-0 flex-1 truncate">{label}</span>
    {detail && (
      <span className="shrink-0 text-xs font-normal text-slate-500">
        {detail}
      </span>
    )}
  </button>
);

/** Reprint one or more stacks: students from every stack in one list, each printing on its own stack's version. */
export const PaperStacksReprintDialog: React.FC<ReprintDialogProps> = ({
  stacks: savedStacks,
  rosters,
  onClose,
  onError,
  writtenOnly = false,
  header,
  print = printPaperSheets,
}) => {
  const { canAccessFeature } = useAuth();
  const writtenOn = canAccessFeature(PAPER_HANDWRITTEN_FEATURE);
  // A stack that printed drop-down and drag blanks reprints them the same way.
  const stacks = useMemo(
    () =>
      savedStacks.map((st) =>
        st.batch.blankChoices
          ? {
              ...st,
              quiz: withPaperBlankStimuli(
                st.quiz,
                paperPrintWords(
                  st.translation?.language ?? st.batch.printedGroup?.language
                ),
                { bubbles: true }
              ),
            }
          : st
      ),
    [savedStacks]
  );
  const analyses = useMemo(
    () =>
      stacks.map(({ quiz, batch }) =>
        writtenOnly
          ? writtenOnlyAnalysis(quiz)
          : promptAnalysis(
              quiz,
              analyzePaperQuiz(quiz, {
                written: writtenOn,
                fib: true,
                groups: batchPrintedGroups(batch),
                blanks: !!batch.blankChoices,
              })
            )
      ),
    [stacks, writtenOn, writtenOnly]
  );
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());

  // Each version keeps its own prompt pages, since a group's wording or questions can differ.
  const prompts = useMemo(
    () =>
      stacks.map(({ quiz, batch }, i) => {
        const byId = new Map(quiz.questions.map((q) => [q.id, q]));
        const stimuli = quiz.stimuli ?? [];
        // A response-sheet-only stack reprints with no question text, as it first printed.
        const ids =
          writtenOnly || !analyses[i] || batch.answersOnly
            ? new Set<string>()
            : promptQuestionIds(analyses[i], byId, stimuli);
        return { ids, pages: promptPagesFor(ids, byId, stimuli) };
      }),
    [stacks, analyses, writtenOnly]
  );
  const sheetStimuli = useMemo(
    () => (writtenOnly ? [] : (stacks[0]?.quiz.paperSheetStimuli ?? [])),
    [writtenOnly, stacks]
  );
  const imageStimuli = useMemo(() => {
    const seen = new Set(sheetStimuli.map((s) => s.id));
    const promptStimuli = prompts.flatMap((p) =>
      Object.values(p.pages).flatMap((page) => page.stimuli)
    );
    return [
      ...sheetStimuli,
      ...promptStimuli.filter((s) => !seen.has(s.id) && !!seen.add(s.id)),
    ];
  }, [sheetStimuli, prompts]);
  const sheetImages = usePaperSheetStimulusImages(imageStimuli);
  // A question-text sheet is the whole test, so it reprints its stimuli in the places its page maps reserved.
  const usedTestStimuli = useMemo(() => {
    const out = new Map<string, QuizStimulus>();
    stacks.forEach(({ quiz, batch }, i) => {
      if (writtenOnly || batch.sheetLayout !== 'questions' || !analyses[i])
        return;
      const byId = new Map(quiz.questions.map((q) => [q.id, q]));
      const used = new Set(
        analyses[i].entries.flatMap(
          (e) => byId.get(e.questionId)?.stimulusIds ?? []
        )
      );
      for (const st of quiz.stimuli ?? [])
        if (used.has(st.id)) out.set(st.id, st);
    });
    return [...out.values()];
  }, [stacks, analyses, writtenOnly]);
  const testStimulusFiles = usePaperTestStimulusFiles(usedTestStimuli);
  const stimuliLayouts = useMemo(
    () =>
      stacks.map(({ quiz, batch, translation }, i) => {
        if (
          usedTestStimuli.length === 0 ||
          testStimulusFiles.loading ||
          batch.sheetLayout !== 'questions' ||
          !analyses[i]
        )
          return null;
        const entries = analyses[i].entries;
        const set: SheetStimuliSet = {
          entries,
          mapIds: entries.map((e) => e.questionId),
          slots: entries,
          plan: planSheetStimuli(
            entries.map((e) => ({ questionId: e.questionId, row: e.label })),
            new Map(quiz.questions.map((q) => [q.id, q])),
            quiz.stimuli ?? [],
            testStimulusFiles.files,
            browserBlockMeasure() ?? estimateBlockMm,
            paperPrintWords(translation?.language)
          ),
        };
        return { set, layout: layoutSheetStimuli([set], prompts[i].ids) };
      }),
    [stacks, analyses, prompts, usedTestStimuli, testStimulusFiles]
  );

  const blockers = useMemo(
    () =>
      stacks.map(({ quiz, batch }, i) => {
        // The block-sized rows are unknown until the stimulus files load.
        const loading =
          batch.sheetLayout === 'questions' && testStimulusFiles.loading;
        const layout = stimuliLayouts[i];
        const base = reprintBlocker(
          batch,
          analyses[i],
          loading ? undefined : layout?.layout.stimulusMm,
          quiz.updatedAt
        );
        if (base) return base;
        if (loading) return null;
        const byId = new Map(quiz.questions.map((q) => [q.id, q]));
        return reprintPromptBlocker(
          batch,
          new Set([...prompts[i].ids, ...(layout?.layout.promptIds ?? [])]),
          {
            ...promptRowsFor([prompts[i].pages], false),
            ...(layout
              ? blockPromptRows(layout.layout, [layout.set], byId, false)
              : {}),
          }
        );
      }),
    [stacks, analyses, prompts, stimuliLayouts, testStimulusFiles.loading]
  );
  const open = blockers.flatMap((b, i) => (b ? [] : [i]));
  const blocker = open.length === 0 ? blockers[0] : null;
  const classes = useMemo(() => {
    const byRoster = new Map<
      string,
      {
        roster: ClassRoster;
        rows: { key: string; stack: number; seat: number; student: Student }[];
      }
    >();
    stacks.forEach(({ batch }, stack) => {
      if (blockers[stack]) return;
      for (const { roster, seats } of reprintClasses(batch, rosters)) {
        const entry = byRoster.get(roster.id) ?? { roster, rows: [] };
        for (const { seat, student } of seats)
          entry.rows.push({ key: pickKey(stack, seat), stack, seat, student });
        byRoster.set(roster.id, entry);
      }
    });
    const out = [...byRoster.values()];
    if (stacks.length > 1)
      for (const c of out)
        c.rows.sort((a, b) =>
          studentName(a.student).localeCompare(studentName(b.student))
        );
    return out;
  }, [stacks, blockers, rosters]);
  const toggle = (key: string) => {
    const next = new Set(picked);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setPicked(next);
  };
  const keysOf = (stack: number) =>
    classes.flatMap((c) =>
      c.rows.filter((r) => r.stack === stack).map((r) => r.key)
    );
  const pickedStacks = [
    ...new Set(
      classes.flatMap((c) =>
        c.rows.filter((r) => picked.has(r.key)).map((r) => r.stack)
      )
    ),
  ].sort((a, b) => a - b);

  const canPrint =
    !blocker &&
    picked.size > 0 &&
    !sheetImages.loading &&
    !testStimulusFiles.loading;

  const handlePrint = () => {
    if (sheetImages.failed.length > 0) {
      onError(stimulusLoadErrorMessage(sheetImages.failed));
      return;
    }
    const stackIndex = pickedStacks[0];
    if (stackIndex === undefined) return;
    const { quiz, batch, translation } = stacks[stackIndex];
    const analysis = analyses[stackIndex];
    const { ids: basePromptIds, pages: promptPages } = prompts[stackIndex];
    const stimuli = stimuliLayouts[stackIndex];
    const forSet = stimuli?.layout.sets[0];
    const promptIds = new Set([
      ...basePromptIds,
      ...(stimuli?.layout.promptIds ?? []),
    ]);
    const versionQuestions = new Map(quiz.questions.map((q) => [q.id, q]));
    const rowSlots = sheetRowSlots(analysis);
    const writtenTexts = Object.fromEntries(
      analysis.written.flatMap((w) => {
        const q = versionQuestions.get(w.questionId);
        const text = q?.type === 'FIB' ? letteredBlanks(q.text) : q?.text;
        return text && !promptIds.has(w.questionId) && !batch.answersOnly
          ? [[w.questionId, text]]
          : [];
      })
    );
    const seats = new Set(
      [...picked].flatMap((k) => {
        const [s, seat] = k.split(':').map(Number);
        return s === stackIndex ? [seat] : [];
      })
    );
    const remaining = new Set(
      [...picked].filter((k) => !k.startsWith(`${stackIndex}:`))
    );
    const done = remaining.size === 0;
    const waitsForImages = imageStimuli.length > 0 || !!stimuli;
    try {
      print({
        batchId: batch.id,
        quizTitle: quiz.title,
        questionCount: batch.questionCount,
        choiceCount: batch.choiceCount,
        ...(batch.columnsPerPage || batch.sheetLayout
          ? { columnsPerPage: paperGridOf(batch) }
          : {}),
        ...(batch.sheetLayout === 'questions'
          ? {
              questionTexts: rowSlots.map((id) => {
                const q = id ? versionQuestions.get(id) : undefined;
                if (!q) return { text: '', choices: [] };
                const tr = translation?.questions[q.id];
                const stimulus = forSet?.rows.get(q.id);
                const english = batch.choiceOrder?.[q.id] ?? [];
                return {
                  text: plainPromptText(
                    tr?.text?.trim() ? tr.text : promptLabel(q)
                  ),
                  choices: english.map((c) => tr?.choices?.[c] ?? c),
                  ...choicePictureFields(q, english),
                  ...(stimulus ? { stimulus } : {}),
                };
              }),
              sectionHeadings: sheetSectionHeadings(
                quiz,
                analysis.entries.map((e) => e.questionId),
                browserBlockMeasure() ?? estimateBlockMm
              ),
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
        ...(analysis.groups.length > 0
          ? {
              groupTexts: Object.fromEntries(
                Object.entries(
                  groupTextsFor(
                    analysis,
                    versionQuestions,
                    batch.choiceOrder ?? {}
                  )
                ).map(([id, t]) => {
                  const tr = translation?.questions[id];
                  const stimulus = forSet?.rows.get(id);
                  return [
                    id,
                    {
                      ...t,
                      ...(tr?.text?.trim() ? { text: tr.text } : {}),
                      options: t.options.map((o) => tr?.choices?.[o] ?? o),
                      ...(t.terms
                        ? {
                            terms: t.terms.map(
                              (term) => tr?.terms?.[term] ?? term
                            ),
                          }
                        : {}),
                      ...(stimulus ? { stimulus } : {}),
                    },
                  ];
                })
              ),
            }
          : {}),
        ...(batch.pageMaps
          ? {
              pageMaps: batch.pageMaps,
              writtenTexts,
              ...rubricsJobField(batch.pageMaps, (id) =>
                rubricOfQuestion(versionQuestions.get(id))
              ),
              ...(forSet && stimuli
                ? {
                    ...(promptIds.size > 0
                      ? {
                          prompts: Object.fromEntries(
                            [...promptIds].flatMap((id) => {
                              const text = versionQuestions.get(id)?.text;
                              if (text === undefined) return [];
                              const block = forSet.prompts[id];
                              return [
                                [
                                  id,
                                  {
                                    text,
                                    stimuli: [],
                                    ...(block ? { block } : {}),
                                  },
                                ],
                              ];
                            })
                          ),
                        }
                      : {}),
                    stimulusBlocks: forSet.written,
                    pagesBefore: forSet.pagesBefore,
                    resourcePages: stimuli.set.plan.resourcePages,
                  }
                : promptIds.size > 0
                  ? { prompts: promptPages }
                  : {}),
            }
          : {}),
        ...(imageStimuli.length > 0
          ? {
              ...(sheetStimuli.length > 0 ? { sheetStimuli } : {}),
              stimulusImageSrc: sheetImages.src,
            }
          : {}),
        // Closing revokes the image URLs, so wait until the print window has them.
        ...(done && waitsForImages ? { onImagesReady: onClose } : {}),
        sheets: reprintSheets(reprintClasses(batch, rosters), seats),
      });
      if (!done) setPicked(remaining);
      else if (!waitsForImages) onClose();
    } catch (err) {
      onError(
        err instanceof Error ? err.message : 'Could not print response sheets.'
      );
    }
  };

  return (
    <Modal
      accent={LIBRARY_HEADER_ACCENTS.quiz}
      isOpen
      onClose={onClose}
      title={
        writtenOnly ? 'Print written response sheets' : 'Print response sheets'
      }
      maxWidth="max-w-md"
      footer={
        <div className="flex justify-center gap-2">
          <button
            type="button"
            onClick={onClose}
            {...tourTypeAttr('quiz-reprint.cancel', 'quiz')}
            className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-100"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handlePrint}
            disabled={!canPrint}
            {...tourTypeAttr('quiz-reprint.print', 'quiz')}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-blue-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-blue-dark disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Printer className="h-4 w-4" />
            {pickedStacks.length > 1
              ? `Print 1 of ${pickedStacks.length}`
              : 'Print'}
          </button>
        </div>
      }
    >
      <div className="space-y-3 pb-2">
        {blocker ? (
          <p className="flex items-start gap-2 text-sm text-slate-700">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            {BLOCKED_MESSAGE[blocker]}
          </p>
        ) : (
          <>
            <p className="text-sm text-slate-700">
              Pick the students who need a new sheet.
            </p>
            <div className="max-h-72 divide-y divide-slate-200 overflow-y-auto border-y border-slate-200 pb-2">
              {header?.({ picked, setPicked, keysOf })}
              {classes.map(({ roster, rows }) => (
                <div key={roster.id} className="py-2">
                  <SectionLabel
                    as="p"
                    size="xs"
                    weight="semibold"
                    tracking="wide"
                    space="none"
                    className="px-1"
                  >
                    {roster.name}
                  </SectionLabel>
                  {rows.map(({ key, seat, student }) => (
                    <ReprintCheckRow
                      key={key}
                      label={studentName(student)}
                      checked={picked.has(key)}
                      onToggle={() => toggle(key)}
                      anchor={tourFieldAttr(
                        'quiz-reprint.student',
                        'quiz',
                        String(seat)
                      )}
                    />
                  ))}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};
