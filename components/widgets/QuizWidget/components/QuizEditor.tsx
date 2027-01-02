import { TextField } from '@/components/common/TextField';
import { Button } from '@/components/common/Button';
import { SplitButton } from '@/components/common/SplitButton';
import { AiActionButton } from '@/components/common/AiActionButton';
import { AUDIO_QUESTION_LABEL } from '@/utils/quizPromptText';
import { MathText } from '@/components/common/MathText';
import { accentSetForLanguage, answerAccents } from '@/config/studentKeyboards';
import {
  AccentLanguageRow,
  AnswerKeyboardLinks,
} from './AnswerKeyboardControls';
import React, {
  useId,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  Copy,
  GripVertical,
  ClipboardPen,
  Heading,
  KeyRound,
  Library,
  Mic,
  MousePointerClick,
  Plus,
  Shuffle,
  Tag,
  Trash2,
} from 'lucide-react';
import {
  QuestionTargetTag,
  QuizOrderEntry,
  QuizModifiedLevel2,
  QuizQuestion,
  QuizQuestionType,
  Rubric,
  isFreeResponseType,
} from '@/types';
import {
  tourFieldAttr,
  tourTypeAttr,
  type TourAnchorId,
} from '@/config/tourAnchors';
import { BankSlotDetail, BankSlotRow } from './BankSlotRow';
import { SectionRow } from './SectionRow';
import { sectionQuestionCounts } from '@/utils/quizSections';
import { findSlotSource, slotEligibleFromSource } from './bankSlotHelpers';
import { BankPickerModal } from './BankPickerModal';
import { SaveToBankModal } from './SaveToBankModal';
import type { QuizEditorBankApi } from './QuizEditorModal';
import { SortableList } from '@/components/common/SortableList';
import { DriveFileAttachment } from '@/components/common/DriveFileAttachment';
import { AIGeneratorOverlay } from '@/components/common/AIGeneratorOverlay';
import { AI_PROMPT_TEXTAREA_CLASS } from '@/components/common/aiPanelStyles';
import { useAuth } from '@/context/useAuth';
import { usePaperAnswerSheetsGate } from '@/hooks/usePaperAnswerSheetsGate';
import {
  MatchingAnswerEditor,
  OrderingAnswerEditor,
  type MatchingAnswerEditorProps,
} from './MatchingOrderingEditor';
import { labelClass } from './quizEditorFieldStyles';
import { DraftNumberInput } from './DraftNumberInput';
import {
  ModifiedStimulusSection,
  QuestionStimulusSection,
  SlotStimulusSection,
} from './StimulusManagerPanel';
import {
  ResponseFormatControl,
  SpokenResponseSettings,
} from './ResponseFormatSection';
import { useWhiteboardImageUpload } from './useWhiteboardImageUpload';
import { driveImageUrl } from '@/utils/quizStimuli';
import { ANSWER_IMAGE_DRIVE_TIME } from '@/utils/quizAnswerImages';
import { canAccessQuizWhiteboardResponse } from '@/utils/quizMediaAccess';

import { QuizAuthoringAdvisory } from './QuizAuthoringAdvisory';
import { RubricBuilderPanel } from './RubricBuilderPanel';
import { PassageRefField } from './PassageRefField';
import {
  AddPartButton,
  OrderingCreditSelect,
  QuestionPartHeader,
} from './QuestionPartsField';
import { WordLimitFields } from './WordLimitFields';
import { FibBlanksEditor } from './FibBlanksEditor';
import {
  FibBlankTypeSelect,
  FibDropdownEditor,
  FibWordBankEditor,
} from './FibBlankTypeEditor';
import { blankTypeOf } from '@/utils/quizBlankTypes';
import { AnswerKeyKeyboard } from './AnswerKeyKeyboard';
import { isMultiBlank } from '@/utils/quizFibBlanks';
import { CalcAnswerField, CalcNumbersSection } from './CalcQuestionFields';
import { addCalcVariableUpdate, nextCalcName } from '@/utils/quizCalcEditor';
import { ChoiceOptionsEditor } from './ChoiceOptionsEditor';
import { questionPartLabels } from '@/utils/quizPartGroups';
import { TargetChips } from '@/components/quiz/targets/TargetChips';
import { TargetPicker } from '@/components/quiz/targets/TargetPicker';
import { useStandardsFromPrompt } from '@/components/quiz/targets/useStandardsFromPrompt';
import {
  FibAnswerField,
  NeedsAnswerNotice,
  QuestionPromptField,
  QuestionTargetsField,
  QuestionModifiedField,
  QuestionExplanationField,
  QuestionTypeSelect,
} from './QuestionFields';
import {
  QUESTION_TYPES,
  questionTypeChangeUpdates,
  teacherScoredQuestion,
  teacherScoredUpdates,
} from './questionFieldUpdates';
import { isTeacherScored } from '@/utils/quizTeacherScored';
import { CategorizeEditor } from './CategorizeEditor';
import { MetaInlineContext } from '@/components/common/metaInlineContext';
import { rubricTotalPoints } from '@/utils/rubricPoints';
import { withOwnCriterionIds } from '@/utils/rubricOverrideResolution';
import {
  compactLevel2,
  hasLevel2Version,
  hasModifiedVersion,
} from '@/functions/src/shared/quizModificationLevels';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import {
  countQuestionsNeedingKey,
  questionNeedsKey,
} from '@/utils/quizNeedsKey';
import { notScoredQuestionIds } from '@/utils/quizSectionScoring';
import type { QuizEditorController } from './useQuizEditorState';
import type { QuizGenType } from '@/utils/ai';
import { Checkbox } from '@/components/common/Checkbox';
import { StatusBadge } from '@/components/common/StatusBadge';
import { SectionLabel } from '@/components/common/SectionLabel';
import { IconButton } from '@/components/common/IconButton';

interface PaneProps {
  state: QuizEditorController;
  aiEnabled: boolean;
  bankApi?: QuizEditorBankApi;
  titleSlot?: React.ReactNode;
  inheritedTargets?: QuestionTargetTag[];
  onAddAnswerKey?: () => void;
  allowSections?: boolean;
  rescoredAssignmentCount?: number;
}

const EMPTY_DISTRACTORS: readonly string[] = Object.freeze([]);

const getEntryId = (e: QuizOrderEntry) => e.id;

const ALL_QUESTION_TYPES = QUESTION_TYPES.map((t) => t.value);
const BASE_QUESTION_TYPES = ALL_QUESTION_TYPES.filter(
  (t) => t !== 'Categorize'
);

const TYPE_BADGE: Record<QuizQuestionType, string> = {
  MC: 'bg-blue-100 text-blue-700',
  FIB: 'bg-amber-100 text-amber-800',
  Matching: 'bg-orange-100 text-orange-700',
  Ordering: 'bg-teal-100 text-teal-700',
  MA: 'bg-emerald-100 text-emerald-700',
  Categorize: 'bg-indigo-100 text-indigo-700',
  'free-response': 'bg-rose-100 text-rose-700',
};

const quizContextPanePropsEqual = (prev: PaneProps, next: PaneProps): boolean =>
  prev.aiEnabled === next.aiEnabled &&
  prev.bankApi === next.bankApi &&
  prev.state.questions === next.state.questions &&
  prev.state.stimuli === next.state.stimuli &&
  prev.state.order === next.state.order &&
  prev.state.bankSlots === next.state.bankSlots &&
  prev.state.sections === next.state.sections &&
  prev.state.selectedId === next.state.selectedId &&
  prev.state.checkedIds === next.state.checkedIds &&
  prev.titleSlot === next.titleSlot &&
  prev.inheritedTargets === next.inheritedTargets &&
  prev.onAddAnswerKey === next.onAddAnswerKey &&
  prev.allowSections === next.allowSections &&
  prev.rescoredAssignmentCount === next.rescoredAssignmentCount &&
  prev.state.error === next.state.error;

export const QuizEditorContextPane = React.memo(function QuizEditorContextPane({
  state,
  aiEnabled,
  bankApi,
  titleSlot,
  inheritedTargets,
  onAddAnswerKey,
  allowSections = true,
  rescoredAssignmentCount = 0,
}: PaneProps) {
  const { canAccessQuizMediaResponse, canAccessFeature } = useAuth();
  const mediaResponseAllowed = canAccessQuizMediaResponse();
  const sectionScoringOn = canAccessFeature('quiz-section-scoring');
  const {
    questions,
    stimuli,
    order,
    bankSlots,
    sections,
    addSection,
    updateSection,
    removeSection,
    selectedId,
    setSelectedId,
    addQuestion,
    deleteQuestion,
    duplicateQuestion,
    reorderEntries,
    addBankSlot,
    removeBankSlot,
    insertQuestions,
    checkedIds,
    toggleChecked,
    setAllChecked,
    deleteChecked,
    applyTargets,
    error,
    setShowAiPrompt,
  } = state;
  const [bulkPickerOpen, setBulkPickerOpen] = useState(false);
  const [bankPickerOpen, setBankPickerOpen] = useState(false);
  const [saveToBankOpen, setSaveToBankOpen] = useState(false);
  const [bankNotice, setBankNotice] = useState<string | null>(null);

  const questionsById = useMemo(
    () => new Map(questions.map((q) => [q.id, q])),
    [questions]
  );
  const slotsById = useMemo(
    () => new Map(bankSlots.map((s) => [s.id, s])),
    [bankSlots]
  );
  const sectionsById = useMemo(
    () => new Map(sections.map((s) => [s.id, s])),
    [sections]
  );
  const [sectionCounts, sectionPartCounts] = useMemo(() => {
    const slotCounts = new Map(bankSlots.map((s) => [s.id, s.count ?? 0]));
    const groups = new Map(questions.map((q) => [q.id, q.partGroup]));
    return [
      sectionQuestionCounts(order, slotCounts, groups),
      sectionQuestionCounts(order, slotCounts),
    ];
  }, [order, bankSlots, questions]);
  const lastSectionId = [...order]
    .reverse()
    .find((e) => e.kind === 'section')?.id;
  const questionNumberById = useMemo(() => {
    const map = new Map<string, number>();
    let n = 0;
    for (const e of order) if (e.kind === 'question') map.set(e.id, n++);
    return map;
  }, [order]);
  const partLabels = useMemo(() => questionPartLabels(questions), [questions]);
  const bankSources = bankApi?.sources;
  const eligibleBySlotId = useMemo(() => {
    const map = new Map<string, number | null>();
    for (const s of bankSlots)
      map.set(s.id, slotEligibleFromSource(findSlotSource(bankSources, s), s));
    return map;
  }, [bankSlots, bankSources]);
  const checkedQuestions = useMemo(
    () => questions.filter((q) => checkedIds.has(q.id)),
    [questions, checkedIds]
  );
  const banksAvailable = !!bankApi && bankApi.sources.length > 0;
  const unscoredIds = useMemo(
    () => notScoredQuestionIds({ order, sections }),
    [order, sections]
  );
  const needsKeyCount = useMemo(
    () => countQuestionsNeedingKey(questions, unscoredIds),
    [questions, unscoredIds]
  );

  return (
    <div className="flex flex-col h-full">
      {/* Settings strip */}
      <div className="px-5 py-4 border-b border-slate-200 space-y-3 bg-white shrink-0 empty:hidden">
        {titleSlot}
      </div>

      {/* Question list */}
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar bg-slate-50 px-5 pb-5 pt-4">
        <div className="flex items-center justify-between mb-2">
          <SectionLabel as="h4" size="xs" tracking="wider" space="none">
            Questions ({questions.length})
            {bankSlots.length > 0 && (
              <span className="ml-1.5 normal-case tracking-normal font-semibold text-brand-blue-primary">
                + {bankSlots.length} bank{' '}
                {bankSlots.length === 1 ? 'draw' : 'draws'}
              </span>
            )}
          </SectionLabel>
          <div className="flex items-center gap-2">
            {checkedIds.size > 0 && (
              <>
                <span className="text-xs font-semibold text-slate-600">
                  {checkedIds.size} selected
                </span>
                <Button
                  type="button"
                  onClick={() => setBulkPickerOpen(true)}
                  {...tourTypeAttr('quiz-editor.bulk-tag', 'quiz')}
                  variant="outline"
                  textCase="sentence"
                  size="xs"
                >
                  <Tag className="w-3.5 h-3.5" />
                  Tag
                </Button>
                {bankApi && (
                  <Button
                    type="button"
                    onClick={() => setSaveToBankOpen(true)}
                    {...tourTypeAttr('quiz-editor.bulk-save-bank', 'quiz')}
                    variant="outline"
                    textCase="sentence"
                    size="xs"
                  >
                    <Library className="w-3.5 h-3.5" />
                    Save to bank…
                  </Button>
                )}
                <Button
                  type="button"
                  onClick={deleteChecked}
                  {...tourTypeAttr('quiz-editor.bulk-delete', 'quiz')}
                  variant="outline"
                  textCase="sentence"
                  size="xs"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </Button>
                <button
                  type="button"
                  onClick={() => setAllChecked(false)}
                  {...tourTypeAttr('quiz-editor.bulk-clear', 'quiz')}
                  className="px-2 py-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
                >
                  Clear
                </button>
              </>
            )}
            {aiEnabled && (
              <AiActionButton
                onClick={() => setShowAiPrompt(true)}
                anchor={tourTypeAttr('quiz-editor.draft-ai', 'quiz')}
                title="Generate questions with AI"
              />
            )}
            <SplitButton
              label="Add"
              icon={Plus}
              onClick={addQuestion}
              anchor={tourTypeAttr('quiz-editor.add-question', 'quiz')}
              menuLabel="More ways to add"
              menuAnchor={tourTypeAttr('quiz-editor.add-menu', 'quiz')}
              items={
                bankApi || allowSections
                  ? [
                      {
                        key: 'blank',
                        label: 'Blank question',
                        icon: Plus,
                        onClick: addQuestion,
                        anchor: tourTypeAttr('quiz-editor.add-blank', 'quiz'),
                      },
                      ...(canAccessFeature('quiz-teacher-scored-items')
                        ? [
                            {
                              key: 'teacher-scored',
                              label: 'Teacher scored question',
                              icon: ClipboardPen,
                              onClick: () => {
                                const added = teacherScoredQuestion();
                                insertQuestions([added], []);
                                setSelectedId(added.id);
                              },
                              anchor: tourTypeAttr(
                                'quiz-editor.add-teacher-scored',
                                'quiz'
                              ),
                            },
                          ]
                        : []),
                      ...(allowSections
                        ? [
                            {
                              key: 'section',
                              label: 'Section',
                              icon: Heading,
                              onClick: addSection,
                              anchor: tourTypeAttr(
                                'quiz-editor.add-section',
                                'quiz'
                              ),
                            },
                          ]
                        : []),
                      ...(bankApi
                        ? [
                            {
                              key: 'bank',
                              label: 'From question bank',
                              icon: Shuffle,
                              onClick: () => setBankPickerOpen(true),
                              anchor: tourTypeAttr(
                                'quiz-editor.add-from-bank',
                                'quiz'
                              ),
                              disabled: !banksAvailable,
                              hint: banksAvailable
                                ? undefined
                                : 'Create a bank in the Banks tab first',
                            },
                          ]
                        : []),
                    ]
                  : undefined
              }
            />
          </div>
        </div>

        {order.length === 0 ? (
          <div className="text-center text-slate-500 text-sm py-8 border-2 border-dashed border-slate-300 rounded-lg bg-white">
            No questions yet.
          </div>
        ) : (
          <SortableList
            items={order}
            getId={getEntryId}
            onReorder={reorderEntries}
            renderItem={(entry, handle) => {
              if (entry.kind === 'section') {
                const section = sectionsById.get(entry.id);
                if (!section) return null;
                return (
                  <SectionRow
                    section={section}
                    questionCount={sectionCounts.get(section.id) ?? 0}
                    partCount={sectionPartCounts.get(section.id) ?? 0}
                    canStop={section.id !== lastSectionId}
                    scoringOn={sectionScoringOn}
                    onUpdate={updateSection}
                    onRemove={removeSection}
                    dragHandleAttributes={handle.attributes}
                    dragHandleListeners={handle.listeners}
                  />
                );
              }
              if (entry.kind === 'slot') {
                const slot = slotsById.get(entry.id);
                if (!slot) return null;
                return (
                  <BankSlotRow
                    slot={slot}
                    eligibleCount={eligibleBySlotId.get(slot.id) ?? null}
                    isSelected={slot.id === selectedId}
                    onSelect={setSelectedId}
                    onRemove={removeBankSlot}
                    dragHandleAttributes={handle.attributes}
                    dragHandleListeners={handle.listeners}
                  />
                );
              }
              const q = questionsById.get(entry.id);
              if (!q) return null;
              return (
                <QuestionRow
                  question={q}
                  partLabel={partLabels.get(q.id)}
                  index={questionNumberById.get(q.id) ?? 0}
                  isSelected={q.id === selectedId}
                  isChecked={checkedIds.has(q.id)}
                  onSelect={setSelectedId}
                  onToggleChecked={toggleChecked}
                  onDelete={deleteQuestion}
                  onDuplicate={duplicateQuestion}
                  dragHandleAttributes={handle.attributes}
                  dragHandleListeners={handle.listeners}
                  inheritedTargets={inheritedTargets}
                  keyOptional={unscoredIds.has(q.id)}
                />
              );
            }}
            className="space-y-1.5"
          />
        )}
      </div>
      <div className="max-h-[45%] shrink-0 space-y-2 overflow-y-auto border-t border-slate-200 bg-white px-5 py-3 custom-scrollbar empty:hidden">
        {error && (
          <div className="p-2.5 bg-brand-red-lighter/40 border border-brand-red-primary/20 rounded-lg flex items-center gap-2 text-xs text-brand-red-dark font-bold">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {error}
          </div>
        )}
        {rescoredAssignmentCount > 0 && (
          <div
            role="status"
            className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg flex items-center gap-2 text-xs text-amber-900 font-semibold"
          >
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden />
            <span className="flex-1">
              {rescoredAssignmentCount === 1
                ? 'This quiz has been assigned. Editing it changes those scores. Duplicate it to make a retake.'
                : `This quiz has ${rescoredAssignmentCount} assignments. Editing it changes their scores. Duplicate it to make a retake.`}
            </span>
          </div>
        )}
        {onAddAnswerKey && needsKeyCount > 0 && (
          <div
            role="status"
            className="p-2.5 bg-amber-50 border border-amber-200 rounded-lg flex items-center gap-2 text-xs text-amber-900 font-semibold"
          >
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden />
            <span className="flex-1">
              {needsKeyCount === 1
                ? '1 question still needs an answer.'
                : `${needsKeyCount} questions still need an answer.`}
            </span>
            <button
              type="button"
              onClick={onAddAnswerKey}
              {...tourTypeAttr('quiz-editor.add-answer-key', 'quiz')}
              className="flex items-center gap-1 px-2.5 py-1 bg-white hover:bg-amber-100 border border-amber-300 text-amber-900 rounded-lg text-xs font-bold transition-colors"
            >
              <KeyRound className="w-3.5 h-3.5" aria-hidden />
              Add answer key
            </button>
          </div>
        )}
        {bankNotice && (
          <div
            role="status"
            className="p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-2 text-xs text-emerald-800 font-semibold"
          >
            <Library className="w-4 h-4 shrink-0" aria-hidden />
            <span className="flex-1">{bankNotice}</span>
            <button
              type="button"
              onClick={() => setBankNotice(null)}
              aria-label="Dismiss"
              {...tourTypeAttr('quiz-editor.bank-notice-dismiss', 'quiz')}
              className="text-emerald-700 hover:text-emerald-900"
            >
              ×
            </button>
          </div>
        )}
        {/* Advisory, not validation: it never blocks a save and never shares
            the error styling. */}
        {mediaResponseAllowed && (
          <QuizAuthoringAdvisory questions={questions} />
        )}
      </div>
      {bankPickerOpen && bankApi && (
        <BankPickerModal
          bankApi={bankApi}
          onClose={() => setBankPickerOpen(false)}
          onInsertQuestions={insertQuestions}
          onAddSlot={addBankSlot}
        />
      )}
      {saveToBankOpen && bankApi && (
        <SaveToBankModal
          bankApi={bankApi}
          questions={checkedQuestions}
          stimuli={stimuli}
          onClose={() => setSaveToBankOpen(false)}
          onSaved={(meta) => {
            setBankNotice(
              `Saved ${checkedQuestions.length} ${checkedQuestions.length === 1 ? 'question' : 'questions'} to "${meta.title}".`
            );
            setAllChecked(false);
          }}
        />
      )}
      {bulkPickerOpen && (
        <TargetPicker
          open
          initial={[]}
          allowReplace
          title={`Tag ${checkedIds.size} question${checkedIds.size === 1 ? '' : 's'}`}
          onApply={(tags, mode) => {
            applyTargets([...checkedIds], tags, mode);
            setBulkPickerOpen(false);
          }}
          onClose={() => setBulkPickerOpen(false)}
        />
      )}
    </div>
  );
}, quizContextPanePropsEqual);

interface QuestionRowProps {
  question: QuizQuestion;
  partLabel?: string;
  index: number;
  isSelected: boolean;
  isChecked: boolean;
  onSelect: (id: string) => void;
  onToggleChecked: (id: string, range?: boolean) => void;
  onDelete: (id: string) => void;
  onDuplicate: (id: string) => void;
  dragHandleAttributes: React.HTMLAttributes<HTMLElement>;
  dragHandleListeners: Record<string, (event: Event) => void> | undefined;
  inheritedTargets?: QuestionTargetTag[];
  keyOptional: boolean;
}

const questionRowPropsEqual = (
  prev: QuestionRowProps,
  next: QuestionRowProps
): boolean =>
  prev.question === next.question &&
  prev.partLabel === next.partLabel &&
  prev.index === next.index &&
  prev.isSelected === next.isSelected &&
  prev.isChecked === next.isChecked &&
  prev.onSelect === next.onSelect &&
  prev.onToggleChecked === next.onToggleChecked &&
  prev.onDelete === next.onDelete &&
  prev.onDuplicate === next.onDuplicate &&
  prev.keyOptional === next.keyOptional &&
  prev.inheritedTargets === next.inheritedTargets;

const QuestionRow = React.memo(function QuestionRow({
  question,
  partLabel,
  index,
  isSelected,
  isChecked,
  onSelect,
  onToggleChecked,
  onDelete,
  onDuplicate,
  dragHandleAttributes,
  dragHandleListeners,
  inheritedTargets,
  keyOptional,
}: QuestionRowProps) {
  const ownIds = new Set((question.targets ?? []).map((t) => t.id));
  const mutedTargets = (inheritedTargets ?? []).filter(
    (t) => !ownIds.has(t.id)
  );
  const shownNumber = question.sourceLabel?.trim()
    ? question.sourceLabel
    : String(index + 1);
  return (
    <div
      onClick={() => onSelect(question.id)}
      {...tourFieldAttr('quiz-editor.question-row', 'quiz', String(index + 1))}
      className={`group flex items-center gap-2 px-2.5 py-2 rounded-lg border bg-white cursor-pointer transition-all max-sm:flex-wrap ${
        isSelected
          ? 'border-brand-blue-primary ring-2 ring-brand-blue-primary/15'
          : 'border-slate-200 hover:border-slate-300'
      }`}
    >
      <button
        type="button"
        {...dragHandleAttributes}
        onPointerDown={
          dragHandleListeners?.onPointerDown as
            React.PointerEventHandler<HTMLButtonElement> | undefined
        }
        onClick={(e) => e.stopPropagation()}
        aria-label="Drag to reorder"
        {...tourFieldAttr(
          'quiz-editor.question-drag',
          'quiz',
          String(index + 1)
        )}
        className="text-slate-300 hover:text-slate-500 cursor-grab active:cursor-grabbing touch-none p-0.5"
      >
        <GripVertical className="w-4 h-4" />
      </button>
      <Checkbox
        checked={isChecked}
        onClick={(e) => e.stopPropagation()}
        onChange={(_checked, e) =>
          onToggleChecked(
            question.id,
            (e.nativeEvent as MouseEvent).shiftKey === true
          )
        }
        ariaLabel={`Select question ${shownNumber}`}
        anchor={tourFieldAttr(
          'quiz-editor.question-select',
          'quiz',
          String(index + 1)
        )}
        className={`transition-opacity ${
          isChecked
            ? 'opacity-100'
            : 'opacity-0 group-hover:opacity-100 touch:opacity-100'
        }`}
      />
      {/* An imported question shows the number the test printed, so the list matches the paper. */}
      <span className="text-slate-500 font-mono font-bold text-xs min-w-5 shrink-0 text-center whitespace-nowrap">
        {shownNumber}
      </span>
      {partLabel && (
        <span className="shrink-0 text-xs font-bold text-slate-600 whitespace-nowrap">
          {partLabel}
        </span>
      )}
      <span
        className={`shrink-0 flex items-center gap-0.5 px-1.5 py-0.5 rounded-sm text-xxs font-bold uppercase tracking-wider ${TYPE_BADGE[question.type]}`}
      >
        {isTeacherScored(question)
          ? 'Teacher'
          : question.type === 'free-response'
            ? 'FRQ'
            : question.type}
        {isFreeResponseType(question.type) && question.recording && (
          <>
            <Mic className="w-2.5 h-2.5" aria-hidden />
            <span className="sr-only">spoken</span>
          </>
        )}
      </span>
      {!keyOptional && questionNeedsKey(question) && (
        <StatusBadge tone="warn" shape="tag" className="shrink-0">
          <AlertCircle className="w-2.5 h-2.5" aria-hidden />
          Needs answer
        </StatusBadge>
      )}
      <span
        role="button"
        tabIndex={0}
        aria-current={isSelected ? 'true' : undefined}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          onSelect(question.id);
        }}
        className="flex-1 min-w-0 flex flex-col gap-0.5 rounded-sm max-sm:order-last max-sm:basis-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue-primary"
      >
        <span className="text-sm text-slate-700 truncate">
          {question.text ? (
            <MathText text={question.text} format />
          ) : question.promptAudio ? (
            <span className="italic text-slate-500">
              {AUDIO_QUESTION_LABEL}
            </span>
          ) : (
            <span className="italic text-slate-500">Untitled question</span>
          )}
        </span>
        {(question.targets?.length ?? 0) + mutedTargets.length > 0 && (
          <span className="flex flex-wrap items-center gap-1">
            {question.targets && question.targets.length > 0 && (
              <TargetChips targets={question.targets} compact max={3} />
            )}
            {mutedTargets.length > 0 && (
              <TargetChips targets={mutedTargets} compact max={3} muted />
            )}
          </span>
        )}
      </span>
      <IconButton
        icon={<Copy className="w-3.5 h-3.5" />}
        label="Duplicate question"
        variant="brand-hover"
        size="xs"
        shape="tight"
        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 touch:opacity-100 max-sm:ml-auto"
        onClick={(e) => {
          e.stopPropagation();
          onDuplicate(question.id);
        }}
        {...tourFieldAttr(
          'quiz-editor.question-duplicate',
          'quiz',
          String(index + 1)
        )}
      />
      <IconButton
        icon={<Trash2 className="w-3.5 h-3.5" />}
        label="Delete question"
        variant="danger-hover"
        size="xs"
        shape="tight"
        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 touch:opacity-100"
        onClick={(e) => {
          e.stopPropagation();
          onDelete(question.id);
        }}
        {...tourFieldAttr(
          'quiz-editor.question-delete',
          'quiz',
          String(index + 1)
        )}
      />
    </div>
  );
}, questionRowPropsEqual);

const quizDetailPanePropsEqual = (prev: PaneProps, next: PaneProps): boolean =>
  prev.bankApi === next.bankApi &&
  prev.state.questions === next.state.questions &&
  prev.state.selectedQuestion === next.state.selectedQuestion &&
  prev.state.selectedSlot === next.state.selectedSlot &&
  prev.state.order === next.state.order &&
  prev.state.sections === next.state.sections &&
  prev.state.stimuli === next.state.stimuli;

export const QuizEditorDetailPane = React.memo(function QuizEditorDetailPane({
  state,
  bankApi,
  allowSections = true,
}: PaneProps) {
  const fieldId = useId();
  const {
    selectedQuestion,
    selectedSlot,
    questions,
    updateQuestion,
    updateBankSlot,
    removeBankSlot,
  } = state;
  const [pickerOpen, setPickerOpen] = useState(false);

  const selectedQuestionId = selectedQuestion?.id ?? null;
  const handleMatchingChange = useCallback(
    (next: Parameters<MatchingAnswerEditorProps['onChange']>[0]) => {
      if (selectedQuestionId) updateQuestion(selectedQuestionId, next);
    },
    [selectedQuestionId, updateQuestion]
  );
  const handleRecordingChange = useCallback(
    (updates: Partial<QuizQuestion>) => {
      if (selectedQuestionId) updateQuestion(selectedQuestionId, updates);
    },
    [selectedQuestionId, updateQuestion]
  );
  const handleOrderingChange = useCallback(
    (
      correctAnswer: string,
      orderingImages: string[] | undefined,
      imageOnlyAnswers: QuizQuestion['imageOnlyAnswers']
    ) => {
      if (selectedQuestionId)
        updateQuestion(selectedQuestionId, {
          correctAnswer,
          orderingImages,
          imageOnlyAnswers,
        });
    },
    [selectedQuestionId, updateQuestion]
  );

  const { user, canAccessQuizMediaResponse, canAccessFeature } = useAuth();
  const paperSheetsOn = usePaperAnswerSheetsGate();
  const mediaResponseAllowed = canAccessQuizMediaResponse();
  const whiteboardAllowed = canAccessQuizWhiteboardResponse({
    canAccessQuizMediaResponse,
    canAccessFeature,
  });
  const uploadWhiteboardImage = useWhiteboardImageUpload();
  const blankTypesOn = canAccessFeature('quiz-blank-types');
  const defaultAccents = accentSetForLanguage(state.language) ?? 'es';
  const uploadAnswerImage = useCallback(
    async (file: File): Promise<string | null> => {
      const uploaded = await uploadWhiteboardImage(
        file,
        `quiz-answer-${crypto.randomUUID()}`,
        { fixedTime: ANSWER_IMAGE_DRIVE_TIME }
      );
      return uploaded ? driveImageUrl(uploaded.driveFileId) : null;
    },
    [uploadWhiteboardImage]
  );
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const modifiedPromptRef = useRef<HTMLTextAreaElement>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  const promptTextRef = useRef(selectedQuestion?.text);
  const readPrompt = useCallback(
    () => promptRef.current?.value ?? promptTextRef.current,
    []
  );
  const targetsRef = useRef(selectedQuestion?.targets);
  useLayoutEffect(() => {
    targetsRef.current = selectedQuestion?.targets;
    promptTextRef.current = selectedQuestion?.text;
  });
  const readTargets = useCallback(() => targetsRef.current, []);
  const promptStandards = useStandardsFromPrompt(
    updateQuestion,
    readPrompt,
    readTargets
  );
  const [calcSample, setCalcSample] = useState(0);
  const randomNumbersOn = canAccessFeature('quiz-random-numbers');
  const [rubricBuilder, setRubricBuilder] = useState<
    'base' | 'modified' | 'level2' | null
  >(null);
  const [modifiedLevel, setModifiedLevel] = useState<1 | 2>(1);
  const [writingLevel2, setWritingLevel2] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const manualPointsByQuestion = useRef<Map<string, number>>(new Map());

  const [lastSelectedId, setLastSelectedId] = useState(selectedQuestionId);
  if (lastSelectedId !== selectedQuestionId) {
    setLastSelectedId(selectedQuestionId);
    setRubricBuilder(null);
  }

  const selectedHasRubric = !!selectedQuestion?.rubricSnapshot;

  const handleAttachRubric = useCallback(
    (rubric: Rubric, rubricId?: string) => {
      if (!selectedQuestionId) return;
      if (rubricBuilder === 'modified') {
        const modified = withOwnCriterionIds(
          withOwnCriterionIds(rubric, selectedQuestion?.rubricSnapshot),
          selectedQuestion?.modifiedLevel2?.rubricSnapshot
        );
        updateQuestion(selectedQuestionId, {
          modifiedRubricId: rubricId ?? rubric.id,
          modifiedRubricSnapshot: modified,
        });
        setRubricBuilder(null);
        return;
      }
      if (rubricBuilder === 'level2') {
        const level2 = withOwnCriterionIds(
          withOwnCriterionIds(rubric, selectedQuestion?.rubricSnapshot),
          selectedQuestion?.modifiedRubricSnapshot
        );
        updateQuestion(selectedQuestionId, {
          modifiedLevel2: {
            ...selectedQuestion?.modifiedLevel2,
            rubricId: rubricId ?? rubric.id,
            rubricSnapshot: level2,
          },
        });
        setRubricBuilder(null);
        return;
      }
      if (!selectedHasRubric) {
        manualPointsByQuestion.current.set(
          selectedQuestionId,
          selectedQuestion?.points ?? 1
        );
      }
      const points = rubricTotalPoints(rubric);
      const modified = selectedQuestion?.modifiedRubricSnapshot;
      const level2 = selectedQuestion?.modifiedLevel2;
      const dropModified = !!modified && rubricTotalPoints(modified) !== points;
      const dropLevel2 =
        !!level2?.rubricSnapshot &&
        rubricTotalPoints(level2.rubricSnapshot) !== points;
      updateQuestion(selectedQuestionId, {
        rubricId: rubricId ?? rubric.id,
        rubricSnapshot: rubric,
        points,
        ...(dropModified
          ? { modifiedRubricId: undefined, modifiedRubricSnapshot: undefined }
          : {}),
        ...(dropLevel2
          ? {
              modifiedLevel2: compactLevel2({
                ...level2,
                rubricId: undefined,
                rubricSnapshot: undefined,
              }),
            }
          : {}),
      });
      setRubricBuilder(null);
    },
    [
      rubricBuilder,
      selectedQuestionId,
      selectedHasRubric,
      selectedQuestion?.points,
      selectedQuestion?.modifiedRubricSnapshot,
      selectedQuestion?.modifiedLevel2,
      selectedQuestion?.rubricSnapshot,
      updateQuestion,
    ]
  );

  const handleDetachModifiedRubric = useCallback(() => {
    if (!selectedQuestionId) return;
    updateQuestion(selectedQuestionId, {
      modifiedRubricId: undefined,
      modifiedRubricSnapshot: undefined,
    });
    setRubricBuilder(null);
  }, [selectedQuestionId, updateQuestion]);

  const handleDetachLevel2Rubric = useCallback(() => {
    if (!selectedQuestionId) return;
    updateQuestion(selectedQuestionId, {
      modifiedLevel2: compactLevel2({
        ...selectedQuestion?.modifiedLevel2,
        rubricId: undefined,
        rubricSnapshot: undefined,
      }),
    });
    setRubricBuilder(null);
  }, [selectedQuestionId, selectedQuestion?.modifiedLevel2, updateQuestion]);

  const handleDetachRubric = useCallback(() => {
    if (!selectedQuestionId) return;
    const stashed = manualPointsByQuestion.current.get(selectedQuestionId);
    updateQuestion(selectedQuestionId, {
      rubricId: undefined,
      rubricSnapshot: undefined,
      rubricVisibleToStudents: undefined,
      modifiedRubricId: undefined,
      modifiedRubricSnapshot: undefined,
      modifiedLevel2: compactLevel2({
        ...selectedQuestion?.modifiedLevel2,
        rubricId: undefined,
        rubricSnapshot: undefined,
      }),
      points: stashed ?? selectedQuestion?.points ?? 1,
    });
    manualPointsByQuestion.current.delete(selectedQuestionId);
    setRubricBuilder(null);
  }, [
    selectedQuestionId,
    selectedQuestion?.points,
    selectedQuestion?.modifiedLevel2,
    updateQuestion,
  ]);

  if (selectedSlot) {
    return (
      <BankSlotDetail
        key={selectedSlot.id}
        slot={selectedSlot}
        bankApi={bankApi}
        onUpdate={updateBankSlot}
        onRemove={removeBankSlot}
        stimulusSection={
          <SlotStimulusSection
            state={state}
            slotId={selectedSlot.id}
            calculatorAvailable={canAccessFeature('quiz-calculator-stimulus')}
            wordBankAvailable={canAccessFeature('quiz-word-bank')}
            paperPlacement={paperSheetsOn}
          />
        }
      />
    );
  }

  if (!selectedQuestion) {
    return (
      <div className="flex flex-col h-full items-center justify-center text-center px-8 py-12 text-slate-500">
        <MousePointerClick className="w-10 h-10 mb-3 text-slate-400" />
        <h4 className="text-base font-bold text-slate-700 mb-1">
          {questions.length === 0 ? 'No questions yet' : 'Pick a question'}
        </h4>
        {questions.length === 0 && (
          <p className="text-sm max-w-xs">
            Add a question or draft with AI to start editing.
          </p>
        )}
      </div>
    );
  }

  const q = selectedQuestion;
  const timeLimitLockedByRecording = mediaResponseAllowed && !!q.recording;
  const compactRow = mediaResponseAllowed;
  const teacherScored = isTeacherScored(q);
  const keyOptional = notScoredQuestionIds(state).has(q.id);
  const stimulusField = (
    <>
      <QuestionStimulusSection
        state={state}
        questionId={q.id}
        calculatorAvailable={canAccessFeature('quiz-calculator-stimulus')}
        wordBankAvailable={canAccessFeature('quiz-word-bank')}
        pasteScopeRef={paneRef}
        metaList
        paperPlacement={paperSheetsOn}
      />
      <PassageRefField
        question={q}
        stimuli={state.stimuli}
        onChange={(passageRef) => updateQuestion(q.id, { passageRef })}
        onAttach={(sid) => state.toggleStimulusOnQuestion(sid, q.id)}
      />
    </>
  );
  const targetsField = (
    <QuestionTargetsField
      question={q}
      onChange={(targets) => updateQuestion(q.id, { targets })}
      onDokChange={(dok) => updateQuestion(q.id, { dok })}
      promptStandards={promptStandards}
      pickerOpen={pickerOpen}
      onPickerOpenChange={setPickerOpen}
    />
  );
  const level2 = q.modifiedLevel2;
  const editLevel: 1 | 2 = modifiedLevel;
  const level2Started = hasLevel2Version(q) || writingLevel2.has(q.id);
  const setLevel2 = (patch: Partial<QuizModifiedLevel2>) =>
    updateQuestion(q.id, {
      modifiedLevel2: compactLevel2({ ...q.modifiedLevel2, ...patch }),
    });
  const levelPrompt =
    editLevel === 2
      ? { text: level2?.text ?? '', promptAudio: level2?.promptAudio }
      : { text: q.modifiedText ?? '', promptAudio: q.modifiedPromptAudio };
  const modifiedField = (
    <QuestionModifiedField
      key={q.id}
      question={q}
      onChange={(modifiedText) => updateQuestion(q.id, { modifiedText })}
      level={editLevel}
      added={hasModifiedVersion(q)}
      levelSwitch={
        <SegmentedControl<'1' | '2'>
          role="radiogroup"
          ariaLabel="Modified level"
          value={editLevel === 2 ? '2' : '1'}
          onChange={(v) => setModifiedLevel(v === '2' ? 2 : 1)}
          anchor={tourTypeAttr('quiz-editor.modified-level', 'quiz')}
          options={[
            { value: '1', label: 'Level 1' },
            { value: '2', label: 'Level 2' },
          ]}
        />
      }
      sameAsLevel1={
        editLevel === 2 && !level2Started ? (
          <div className="flex flex-wrap items-center gap-3 py-1">
            <span className="text-xs text-slate-500">Same as Level 1</span>
            <Button
              variant="outline"
              size="xs"
              textCase="sentence"
              onClick={() => {
                setWritingLevel2((prev) => new Set(prev).add(q.id));
                setLevel2({
                  text: q.modifiedText?.trim() ? q.modifiedText : undefined,
                  answer: q.calc?.modifiedAnswer,
                });
              }}
              {...tourTypeAttr('quiz-editor.modified-level2-write', 'quiz')}
            >
              Write Level 2
            </Button>
          </div>
        ) : undefined
      }
      parts={{
        prompt: (
          <QuestionPromptField
            key={`${q.id}:modified:${editLevel}`}
            question={{ ...q, ...levelPrompt }}
            onChange={(updates) => {
              if (editLevel === 2) {
                setLevel2({
                  ...('text' in updates
                    ? { text: updates.text?.length ? updates.text : undefined }
                    : {}),
                  ...('promptAudio' in updates
                    ? { promptAudio: updates.promptAudio }
                    : {}),
                });
                return;
              }
              updateQuestion(q.id, {
                ...('text' in updates
                  ? {
                      modifiedText: updates.text?.length
                        ? updates.text
                        : undefined,
                    }
                  : {}),
                ...('promptAudio' in updates
                  ? { modifiedPromptAudio: updates.promptAudio }
                  : {}),
              });
            }}
            textareaRef={modifiedPromptRef}
            allowBlanks={false}
            anchor={tourTypeAttr('quiz-editor.modified-text', 'quiz')}
            label={null}
            placeholder="The question in simpler words"
            promptAccents={defaultAccents}
            promptMath
            promptFormat
            toolbarTools
            promptAudio={canAccessFeature('quiz-question-audio')}
          />
        ),
        stimuli: (
          <ModifiedStimulusSection
            state={state}
            questionId={q.id}
            level={editLevel}
            calculatorAvailable={canAccessFeature('quiz-calculator-stimulus')}
            wordBankAvailable={canAccessFeature('quiz-word-bank')}
            paperPlacement={paperSheetsOn}
          />
        ),
        hasPrompt: !!levelPrompt.text || !!levelPrompt.promptAudio,
        hasStimuli:
          ((editLevel === 2 ? level2?.stimulusIds : q.modifiedStimulusIds)
            ?.length ?? 0) > 0,
        onClearPrompt: () =>
          editLevel === 2
            ? setLevel2({
                text: undefined,
                promptAudio: undefined,
                answer: undefined,
              })
            : updateQuestion(q.id, {
                modifiedText: undefined,
                modifiedPromptAudio: undefined,
              }),
        onClearStimuli: () =>
          editLevel === 2
            ? setLevel2({ stimulusIds: undefined })
            : updateQuestion(q.id, { modifiedStimulusIds: undefined }),
      }}
    />
  );

  return (
    <div
      ref={paneRef}
      tabIndex={-1}
      className="flex flex-col h-full outline-hidden"
    >
      <div className="flex-1 overflow-y-auto custom-scrollbar px-5 py-4 space-y-4">
        <QuestionPartHeader
          question={q}
          questions={questions}
          onChange={(updates) => updateQuestion(q.id, updates)}
          onUnlink={state.unlinkQuestionPart}
        />
        {/* Question prompt */}
        <QuestionPromptField
          key={`${q.id}:prompt`}
          question={q}
          onChange={(updates) => updateQuestion(q.id, updates)}
          onBlur={() =>
            void promptStandards.onPromptBlur(q.id, q.text, q.targets)
          }
          textareaRef={promptRef}
          promptAccents={defaultAccents}
          promptMath
          promptFormat
          toolbarTools
          promptAudio={canAccessFeature('quiz-question-audio')}
          extras={
            <>
              {stimulusField}
              {modifiedField}
            </>
          }
          onAddNumber={
            randomNumbersOn &&
            q.type === 'FIB' &&
            blankTypeOf(q) === 'typed' &&
            !isMultiBlank(q)
              ? () => {
                  const name = nextCalcName(q.calc);
                  if (name)
                    updateQuestion(q.id, addCalcVariableUpdate(q, name));
                  return name;
                }
              : undefined
          }
        />
        {randomNumbersOn && q.type === 'FIB' && q.calc && (
          <CalcNumbersSection
            question={q}
            onChange={(updates) => updateQuestion(q.id, updates)}
            sample={calcSample}
            onNextSample={() => setCalcSample((n) => n + 1)}
          />
        )}

        {/* Targets and DOK share one line. */}
        <MetaInlineContext.Provider value>
          <div className="flex flex-wrap items-center gap-x-8 border-y border-slate-200 py-1">
            {targetsField}
          </div>
        </MetaInlineContext.Provider>

        {/* Type / format / time / points row */}
        <div
          className={
            compactRow
              ? 'flex flex-wrap items-start gap-3'
              : 'grid grid-cols-3 gap-3 max-sm:grid-cols-2'
          }
        >
          <div className={compactRow ? 'min-w-40 flex-1' : 'max-sm:col-span-2'}>
            <label className={labelClass}>Type</label>
            <QuestionTypeSelect
              question={q}
              types={
                canAccessFeature('quiz-categorize') || q.type === 'Categorize'
                  ? ALL_QUESTION_TYPES
                  : BASE_QUESTION_TYPES
              }
              onSelect={(nextType) => {
                const updates = questionTypeChangeUpdates(q, nextType, {
                  mediaResponseAllowed,
                  stashedPoints: manualPointsByQuestion.current.get(q.id),
                });
                if (!updates) return;
                if (!isFreeResponseType(nextType) && q.rubricSnapshot)
                  manualPointsByQuestion.current.delete(q.id);
                updateQuestion(q.id, updates);
              }}
              onTeacherScored={
                teacherScored || canAccessFeature('quiz-teacher-scored-items')
                  ? () =>
                      updateQuestion(
                        q.id,
                        teacherScoredUpdates(
                          q,
                          manualPointsByQuestion.current.get(q.id)
                        )
                      )
                  : undefined
              }
            />
          </div>
          {compactRow && isFreeResponseType(q.type) && !teacherScored && (
            <div className="min-w-32 flex-1">
              <ResponseFormatControl
                question={q}
                onChange={handleRecordingChange}
                whiteboardAllowed={whiteboardAllowed}
              />
            </div>
          )}
          {/* A recording question's own thinking time and recording limit own the clock. */}
          {!timeLimitLockedByRecording && !teacherScored && (
            <div className={compactRow ? 'w-28 shrink-0' : undefined}>
              <label className={labelClass} htmlFor="question-time-limit">
                Time Limit
              </label>
              <DraftNumberInput
                id="question-time-limit"
                integer
                min={0}
                max={300}
                value={q.timeLimit}
                onCommit={(timeLimit) => updateQuestion(q.id, { timeLimit })}
                unit="Sec"
                anchor={tourTypeAttr('quiz-editor.time-limit', 'quiz')}
              />
            </div>
          )}
          <div
            className={compactRow ? 'w-20 shrink-0' : undefined}
            title={
              compactRow && q.rubricSnapshot
                ? 'Points come from the attached rubric.'
                : undefined
            }
          >
            <label className={labelClass}>Points</label>
            <DraftNumberInput
              integer
              min={1}
              max={100}
              value={q.points ?? 1}
              aria-label="Points"
              disabled={!!q.rubricSnapshot}
              aria-describedby={
                q.rubricSnapshot && !compactRow
                  ? 'question-points-rubric-hint'
                  : undefined
              }
              onCommit={(points) => updateQuestion(q.id, { points })}
              className="disabled:bg-slate-100 disabled:text-slate-600"
              anchor={tourTypeAttr('quiz-editor.points', 'quiz')}
            />
            {q.rubricSnapshot && !compactRow && (
              <p
                id="question-points-rubric-hint"
                className="mt-1 text-xs text-slate-600"
              >
                Points come from the attached rubric.
              </p>
            )}
          </div>
        </div>

        {/* Only an import writes a printed number, so only those questions show the field. */}
        {q.sourceLabel !== undefined && (
          <div className="max-w-48">
            <label className={labelClass} htmlFor="question-source-label">
              Printed number
            </label>
            <TextField
              id="question-source-label"
              value={q.sourceLabel ?? ''}
              onChange={(v) => updateQuestion(q.id, { sourceLabel: v })}
              placeholder="e.g. 2·3"
              anchor={tourTypeAttr('quiz-editor.printed-number', 'quiz')}
            />
          </div>
        )}

        {isFreeResponseType(q.type) &&
          !teacherScored &&
          mediaResponseAllowed && (
            <SpokenResponseSettings
              question={q}
              onChange={handleRecordingChange}
              whiteboardAllowed={whiteboardAllowed}
              onUploadWhiteboardImage={uploadWhiteboardImage}
            />
          )}

        {(q.type === 'Matching' ||
          q.type === 'Ordering' ||
          q.type === 'Categorize' ||
          isMultiBlank(q)) && (
          <div className="flex items-start gap-2">
            <label
              className="flex items-center gap-2 px-3 py-2 bg-white border border-slate-300 rounded-lg cursor-pointer select-none shrink-0"
              title={
                q.type === 'Categorize'
                  ? 'Award partial points for each card in the right category.'
                  : q.type === 'Matching'
                    ? 'Award partial points based on the number of correct pairs.'
                    : q.type === 'FIB'
                      ? 'Award points for each blank filled in correctly.'
                      : q.orderingCredit === 'position'
                        ? 'Award points for each item in its correct position.'
                        : 'Award partial points based on the longest correctly-ordered sequence.'
              }
            >
              <Checkbox
                checked={q.allowPartialCredit === true}
                onChange={(checked) =>
                  updateQuestion(q.id, {
                    allowPartialCredit: checked,
                  })
                }
                anchor={tourTypeAttr('quiz-editor.partial-credit', 'quiz')}
              />
              <span className="font-bold text-xs text-slate-700 whitespace-nowrap">
                Partial credit
              </span>
            </label>
            <OrderingCreditSelect
              question={q}
              onChange={(updates) => updateQuestion(q.id, updates)}
            />
          </div>
        )}

        {q.type === 'FIB' &&
          !q.calc &&
          (blankTypesOn || blankTypeOf(q) !== 'typed') && (
            <FibBlankTypeSelect
              question={q}
              onChange={(updates) => updateQuestion(q.id, updates)}
              disabled={!blankTypesOn}
            />
          )}

        {/* Type-specific answer editor */}
        {q.type === 'MC' || q.type === 'MA' ? (
          <div className="space-y-1">
            <ChoiceOptionsEditor
              key={q.id}
              question={q}
              onChange={(updates) => updateQuestion(q.id, updates)}
              onUploadImage={uploadAnswerImage}
              showShuffleToggle={canAccessFeature('quiz-keep-option-order')}
              allowSelectCount={canAccessFeature('quiz-multi-part-items')}
              onExplanationsChange={(optionExplanations) =>
                updateQuestion(q.id, { optionExplanations })
              }
            />
            {!keyOptional && (
              <NeedsAnswerNotice
                question={q}
                className="flex items-center gap-1 text-xxs font-bold text-amber-700"
              />
            )}
          </div>
        ) : q.type === 'Matching' ? (
          <MatchingAnswerEditor
            key={`${q.id}:matching`}
            correctAnswer={q.correctAnswer}
            answerImages={q.answerImages}
            termImages={q.matchingTermImages}
            imageOnlyAnswers={q.imageOnlyAnswers}
            onUploadImage={uploadAnswerImage}
            matchingDistractors={
              q.matchingDistractors ?? (EMPTY_DISTRACTORS as string[])
            }
            onChange={handleMatchingChange}
          />
        ) : q.type === 'Categorize' ? (
          <CategorizeEditor
            key={`${q.id}:categorize`}
            question={q}
            onChange={(updates) => updateQuestion(q.id, updates)}
            onUploadImage={uploadAnswerImage}
          />
        ) : q.type === 'Ordering' ? (
          <OrderingAnswerEditor
            key={`${q.id}:ordering`}
            correctAnswer={q.correctAnswer}
            orderingImages={q.orderingImages}
            imageOnlyAnswers={q.imageOnlyAnswers}
            onChange={handleOrderingChange}
            onUploadImage={uploadAnswerImage}
          />
        ) : isFreeResponseType(q.type) ? (
          <div className="space-y-3">
            {!timeLimitLockedByRecording && !teacherScored && (
              <>
                <div>
                  <label
                    htmlFor={`${fieldId}-placeholder-optional`}
                    className={labelClass}
                  >
                    Placeholder (optional)
                  </label>
                  <TextField
                    id={`${fieldId}-placeholder-optional`}
                    value={q.placeholder ?? ''}
                    onChange={(v) =>
                      updateQuestion(q.id, { placeholder: v || undefined })
                    }
                    placeholder="e.g. Cite at least two pieces of evidence."
                    anchor={tourTypeAttr('quiz-editor.placeholder', 'quiz')}
                  />
                </div>
                <WordLimitFields
                  question={q}
                  onChange={(updates) => updateQuestion(q.id, updates)}
                />
                <div className="flex items-center justify-between gap-3">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <Checkbox
                      checked={q.noSpellCheck !== true}
                      onChange={(checked) =>
                        updateQuestion(q.id, {
                          noSpellCheck: checked ? undefined : true,
                        })
                      }
                      anchor={tourTypeAttr('quiz-editor.spell-check', 'quiz')}
                    />
                    <span className="font-bold text-xs text-slate-700">
                      Spell check
                    </span>
                  </label>
                  <AnswerKeyboardLinks
                    value={q.answerKeyboard}
                    onChange={(answerKeyboard) =>
                      updateQuestion(q.id, { answerKeyboard })
                    }
                    defaultAccents={defaultAccents}
                  />
                </div>
                {answerAccents(q.answerKeyboard) && (
                  <AccentLanguageRow
                    value={answerAccents(q.answerKeyboard) ?? defaultAccents}
                    onChange={(answerKeyboard) =>
                      updateQuestion(q.id, { answerKeyboard })
                    }
                    anchor={tourTypeAttr(
                      'quiz-editor.answer-accent-language',
                      'quiz'
                    )}
                  />
                )}
              </>
            )}
            <div>
              <label className={labelClass}>Rubric</label>
              {q.rubricSnapshot ? (
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm text-slate-700 font-bold">
                    {q.rubricSnapshot.title || 'Untitled rubric'}
                  </span>
                  <button
                    onClick={() => setRubricBuilder('base')}
                    className="px-2.5 py-1 border border-slate-300 rounded-lg text-xs font-bold text-slate-700"
                    {...tourTypeAttr('quiz-editor.rubric-edit', 'quiz')}
                  >
                    Edit
                  </button>
                  <button
                    onClick={handleDetachRubric}
                    className="px-2.5 py-1 border border-rose-200 rounded-lg text-xs font-bold text-rose-700"
                    {...tourTypeAttr('quiz-editor.rubric-detach', 'quiz')}
                  >
                    Detach
                  </button>
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <Checkbox
                      checked={q.rubricVisibleToStudents === true}
                      onChange={(checked) =>
                        updateQuestion(q.id, {
                          rubricVisibleToStudents: checked ? true : undefined,
                        })
                      }
                      anchor={tourTypeAttr(
                        'quiz-editor.rubric-show-students',
                        'quiz'
                      )}
                    />
                    <span className="font-bold text-xs text-slate-700 whitespace-nowrap">
                      Show to students
                    </span>
                  </label>
                </div>
              ) : (
                <button
                  onClick={() => setRubricBuilder('base')}
                  className="px-3 py-2 border border-slate-300 rounded-lg text-xs font-bold text-slate-700"
                  {...tourTypeAttr('quiz-editor.rubric-attach', 'quiz')}
                >
                  Attach Rubric
                </button>
              )}
              {q.rubricSnapshot && (
                <ModifiedRubricRow
                  label="Modified rubric: Level 1"
                  rubric={q.modifiedRubricSnapshot}
                  onOpen={() => setRubricBuilder('modified')}
                  onDetach={handleDetachModifiedRubric}
                  editTourId="quiz-editor.modified-rubric-edit"
                  detachTourId="quiz-editor.modified-rubric-detach"
                  attachTourId="quiz-editor.modified-rubric-attach"
                />
              )}
              {q.rubricSnapshot && (
                <ModifiedRubricRow
                  label="Modified rubric: Level 2"
                  rubric={q.modifiedLevel2?.rubricSnapshot}
                  emptyValue="Same as Level 1"
                  onOpen={() => setRubricBuilder('level2')}
                  onDetach={handleDetachLevel2Rubric}
                  editTourId="quiz-editor.level2-rubric-edit"
                  detachTourId="quiz-editor.level2-rubric-detach"
                  attachTourId="quiz-editor.level2-rubric-attach"
                />
              )}
            </div>
          </div>
        ) : blankTypeOf(q) === 'dropdown' ? (
          <FibDropdownEditor
            question={q}
            onChange={(updates) => updateQuestion(q.id, updates)}
          />
        ) : q.calc ? (
          <CalcAnswerField
            question={q}
            onChange={(updates) => updateQuestion(q.id, updates)}
            sample={calcSample}
          />
        ) : isMultiBlank(q) ? (
          <div>
            <AnswerKeyKeyboard
              question={q}
              onChange={(updates) => updateQuestion(q.id, updates)}
              keyboard={{ defaultAccents }}
            >
              {({ links, renderInput }) => (
                <FibBlanksEditor
                  key={renderInput ? 'math' : 'text'}
                  question={q}
                  onChange={(updates) => updateQuestion(q.id, updates)}
                  headerExtra={links}
                  renderInput={renderInput}
                />
              )}
            </AnswerKeyKeyboard>
            {!keyOptional && (
              <NeedsAnswerNotice
                question={q}
                className="mt-1 flex items-center gap-1 text-xxs font-bold text-amber-700"
              />
            )}
          </div>
        ) : (
          <FibAnswerField
            keyOptional={keyOptional}
            question={q}
            onChange={(updates) => updateQuestion(q.id, updates)}
            keyboard={{ defaultAccents }}
          />
        )}
        {blankTypeOf(q) === 'drag' && (
          <FibWordBankEditor
            question={q}
            onChange={(updates) => updateQuestion(q.id, updates)}
          />
        )}

        <QuestionExplanationField
          question={q}
          onChange={(updates) => updateQuestion(q.id, updates)}
        />
        {allowSections && (
          <AddPartButton
            question={q}
            questions={questions}
            onAdd={state.addPart}
          />
        )}
      </div>

      {rubricBuilder && isFreeResponseType(q.type) && (
        <RubricBuilderPanel
          key={`${q.id}:${rubricBuilder}`}
          existingSnapshot={
            rubricBuilder === 'modified'
              ? q.modifiedRubricSnapshot
              : rubricBuilder === 'level2'
                ? q.modifiedLevel2?.rubricSnapshot
                : q.rubricSnapshot
          }
          onAttach={handleAttachRubric}
          onDetach={
            rubricBuilder === 'modified'
              ? handleDetachModifiedRubric
              : rubricBuilder === 'level2'
                ? handleDetachLevel2Rubric
                : handleDetachRubric
          }
          requiredTotal={
            rubricBuilder !== 'base' && q.rubricSnapshot
              ? rubricTotalPoints(q.rubricSnapshot)
              : undefined
          }
          onClose={() => setRubricBuilder(null)}
          {...(rubricBuilder === 'modified'
            ? {
                heading: 'Modified rubric: Level 1',
                attachLabel: 'Attach as modified rubric',
              }
            : rubricBuilder === 'level2'
              ? {
                  heading: 'Modified rubric: Level 2',
                  attachLabel: 'Attach as Level 2 rubric',
                }
              : {})}
          teacherUid={user?.uid ?? ''}
        />
      )}
    </div>
  );
}, quizDetailPanePropsEqual);

const ModifiedRubricRow: React.FC<{
  label: string;
  rubric: Rubric | undefined;
  emptyValue?: string;
  onOpen: () => void;
  onDetach: () => void;
  editTourId: TourAnchorId;
  detachTourId: TourAnchorId;
  attachTourId: TourAnchorId;
}> = ({
  label,
  rubric,
  emptyValue,
  onOpen,
  onDetach,
  editTourId,
  detachTourId,
  attachTourId,
}) => (
  <div className="mt-2 flex items-center gap-2 flex-wrap">
    <span className="text-xs font-bold text-slate-500">{label}</span>
    {rubric ? (
      <>
        <span className="text-sm text-slate-700 font-bold">
          {rubric.title || 'Untitled rubric'}
        </span>
        <button
          onClick={onOpen}
          className="px-2.5 py-1 border border-slate-300 rounded-lg text-xs font-bold text-slate-700"
          {...tourTypeAttr(editTourId, 'quiz')}
        >
          Edit
        </button>
        <button
          onClick={onDetach}
          className="px-2.5 py-1 border border-rose-200 rounded-lg text-xs font-bold text-rose-700"
          {...tourTypeAttr(detachTourId, 'quiz')}
        >
          Detach
        </button>
      </>
    ) : (
      <>
        {emptyValue && (
          <span className="text-sm text-slate-500">{emptyValue}</span>
        )}
        <button
          onClick={onOpen}
          className="px-2.5 py-1 border border-slate-300 rounded-lg text-xs font-bold text-slate-700"
          {...tourTypeAttr(attachTourId, 'quiz')}
        >
          Attach
        </button>
      </>
    )}
  </div>
);

interface AiOverlayProps {
  state: QuizEditorController;
}

const QUIZ_TYPE_STEPPER_ROWS: ReadonlyArray<{
  type: QuizGenType;
  label: string;
}> = [
  { type: 'MC', label: 'Multiple Choice' },
  { type: 'FIB', label: 'Fill in the Blank' },
  { type: 'Matching', label: 'Matching' },
  { type: 'Ordering', label: 'Ordering' },
  { type: 'MA', label: 'Choose All That Apply' },
];

export const QuizAiOverlay: React.FC<AiOverlayProps> = ({ state }) => {
  const { canAccessFeature } = useAuth();
  const {
    showAiPrompt,
    setShowAiPrompt,
    aiPrompt,
    setAiPrompt,
    aiTypeCounts,
    setAiTypeCount,
    aiTotalCount,
    aiGenerating,
    aiError,
    setAiFile,
    aiFileExtracting,
    setAiFileExtracting,
    runAiGenerate,
  } = state;

  return (
    <AIGeneratorOverlay
      open={showAiPrompt}
      onClose={() => setShowAiPrompt(false)}
      title="Draft with AI"
      description="New questions are added to the end."
      generating={aiGenerating}
      canGenerate={!!aiPrompt.trim() && !aiFileExtracting && aiTotalCount > 0}
      onGenerate={() => void runAiGenerate()}
      error={aiError}
      generateLabel="Generate Quiz"
      closeAnchor={tourTypeAttr('quiz-editor.ai-close', 'quiz')}
      generateAnchor={tourTypeAttr('quiz-editor.ai-generate', 'quiz')}
    >
      <textarea
        value={aiPrompt}
        onChange={(e) => setAiPrompt(e.target.value)}
        placeholder="e.g. A quiz about the solar system for 3rd graders."
        className={`${AI_PROMPT_TEXTAREA_CLASS} h-24!`}
        autoFocus
        aria-label="Describe your quiz"
        {...tourTypeAttr('quiz-editor.ai-prompt', 'quiz')}
      />
      <div>
        <SectionLabel
          as="div"
          weight="black"
          tone="faint"
          block={false}
          className="flex items-center justify-between mb-1"
        >
          <span>Question Mix</span>
          <span>Total: {aiTotalCount}</span>
        </SectionLabel>
        <ul className="divide-y divide-slate-100 border-y border-slate-200">
          {QUIZ_TYPE_STEPPER_ROWS.map((row) => {
            const value = aiTypeCounts[row.type];
            return (
              <li key={row.type} className="flex items-center gap-3 py-2">
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-bold text-slate-700">
                    {row.label}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setAiTypeCount(row.type, value - 1)}
                    disabled={value <= 0 || aiGenerating}
                    className="w-7 h-7 rounded-lg border border-slate-200 bg-white text-slate-700 font-bold hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed"
                    aria-label={`Decrease ${row.label} count`}
                    {...tourFieldAttr(
                      'quiz-editor.ai-count-dec',
                      'quiz',
                      row.type
                    )}
                  >
                    –
                  </button>
                  <span className="w-6 text-center text-sm font-bold text-slate-800 tabular-nums">
                    {value}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAiTypeCount(row.type, value + 1)}
                    disabled={value >= 15 || aiGenerating}
                    className="w-7 h-7 rounded-lg border border-slate-200 bg-white text-slate-700 font-bold hover:bg-slate-50 disabled:opacity-30 disabled:cursor-not-allowed"
                    aria-label={`Increase ${row.label} count`}
                    {...tourFieldAttr(
                      'quiz-editor.ai-count-inc',
                      'quiz',
                      row.type
                    )}
                  >
                    +
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      {canAccessFeature('ai-file-context') && (
        <DriveFileAttachment
          onFileContent={(content, name) => setAiFile(content, name)}
          onExtractingChange={setAiFileExtracting}
          disabled={aiGenerating}
          anchor={tourTypeAttr('quiz-editor.ai-attach-file', 'quiz')}
        />
      )}
    </AIGeneratorOverlay>
  );
};
