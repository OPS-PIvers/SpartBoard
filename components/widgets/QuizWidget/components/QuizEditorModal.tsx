import { Button } from '@/components/common/Button';
import { EditorTabs } from '@/components/common/EditorTabs';
import React, { useCallback, useMemo, useState } from 'react';
import { AlertTriangle, Plus, Target } from 'lucide-react';
import {
  LibraryFolder,
  QUESTION_BANK_SIZE_WARN,
  QuestionTargetTag,
  QuizBankSlot,
  QuizBehaviorSettings,
  QuizData,
  QuizMetadata,
  QuizOrderEntry,
  QuizQuestion,
  QuizStimulus,
  Rubric,
} from '@/types';
import { quizIncompleteReason } from '@/utils/activityCompleteness';
import type { BankSource } from '@/hooks/useBankSources';
import type { UseQuestionBanksResult } from '@/hooks/useQuestionBanks';
import type { BankContent } from '@/utils/questionBanks';
import { EditorWorkspace } from '@/components/common/EditorWorkspace';
import { useAuth } from '@/context/useAuth';
import {
  QuizAiOverlay,
  QuizEditorContextPane,
  QuizEditorDetailPane,
} from './QuizEditor';
import { StimulusManagerPanel } from './StimulusManagerPanel';
import { AnswerKeyFillModal } from './AnswerKeyFill';
import {
  PromptAudioTakesContext,
  usePromptAudioTakeCleanup,
} from './promptAudioTakes';
import { useQuizEditorState } from './useQuizEditorState';
import { DEFAULT_QUIZ_BEHAVIOR } from '@/utils/quizBehavior';
import { QuizLanguageField } from './QuizLanguageField';
import { sanitizeStimulusPointers } from '@/utils/quizStimuli';
import { withoutBlankOptionKeys } from '@/utils/quizExplanations';
import { quizOrder, quizServedQuestionCount } from '@/utils/questionBanks';
import { FolderSelectField } from '@/components/common/library/FolderSelectField';
import { TargetChips } from '@/components/quiz/targets/TargetChips';
import { TargetPicker } from '@/components/quiz/targets/TargetPicker';
import { useTranslation } from 'react-i18next';
import { tourTypeAttr } from '@/config/tourAnchors';
import { useQuizTranslations } from '@/hooks/useQuizTranslations';
import {
  QuizLanguagesContextPane,
  QuizLanguagesDetailPane,
} from './QuizLanguagesPane';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { StatusBadge } from '@/components/common/StatusBadge';
import { SectionLabel } from '@/components/common/SectionLabel';

const level2Key = (level2: QuizQuestion['modifiedLevel2']): string => {
  if (!level2) return '';
  const set = Object.entries(level2)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return set.length > 0 ? JSON.stringify(set) : '';
};

const EDITOR_TAB_ANCHORS = {
  questions: tourTypeAttr('quiz-editor.tab-questions', 'quiz'),
  stimuli: tourTypeAttr('quiz-editor.tab-stimuli', 'quiz'),
  languages: tourTypeAttr('quiz-editor.tab-languages', 'quiz'),
} as const;

export interface QuizEditorBankApi {
  sources: BankSource[];
  loadBankContent(source: BankSource): Promise<BankContent>;
  appendQuestionsToBank: UseQuestionBanksResult['appendQuestionsToBank'];
  removeDistrictSource?: (source: BankSource) => Promise<void>;
}

interface QuizEditorModalProps {
  isOpen: boolean;
  quiz: QuizData | null;
  rescoredAssignmentCount?: number;
  bankApi?: QuizEditorBankApi;
  onClose: () => void;
  onSave: (
    updatedQuiz: QuizData,
    behavior: QuizBehaviorSettings
  ) => Promise<void>;
  folders?: LibraryFolder[];
  folderId?: string | null;
  onFolderChange?: (folderId: string | null) => void;
  behavior?: QuizBehaviorSettings;
  mode?: 'quiz' | 'bank';
  asPage?: { backLabel: string };
  bankTargets?: QuestionTargetTag[];
  onBankTargetsChange?: (tags: QuestionTargetTag[]) => void;
  bankTargetsDirty?: boolean;
  aiAllowed?: boolean;
  metadata?: QuizMetadata | null;
  hasScannedResponses?: boolean;
  autosave?: boolean;
  aiTimeLimits?: boolean;
  answerKeyFill?: {
    onPickFromDrive?: () => Promise<File | null>;
    onError: (message: string) => void;
  };
}

const stimuliEqual = (a: QuizStimulus[], b: QuizStimulus[]): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const sa = a[i];
    const sb = b[i];
    if (
      sa.id !== sb.id ||
      sa.type !== sb.type ||
      sa.url !== sb.url ||
      (sa.driveFileId ?? '') !== (sb.driveFileId ?? '') ||
      sa.label !== sb.label ||
      (sa.text ?? '') !== (sb.text ?? '') ||
      (sa.playLimit ?? 0) !== (sb.playLimit ?? 0) ||
      (sa.readAloudText ?? '') !== (sb.readAloudText ?? '') ||
      (sa.readAloudSource ?? '') !== (sb.readAloudSource ?? '') ||
      (sa.calculator ?? '') !== (sb.calculator ?? '') ||
      (sa.calculatorSwitch ?? false) !== (sb.calculatorSwitch ?? false) ||
      (sa.alt ?? '') !== (sb.alt ?? '') ||
      (sa.tabLabel ?? '') !== (sb.tabLabel ?? '') ||
      (sa.placement ?? '') !== (sb.placement ?? '') ||
      (sa.paperPlacement ?? '') !== (sb.paperPlacement ?? '') ||
      (sa.wordBankColumns ?? 1) !== (sb.wordBankColumns ?? 1) ||
      JSON.stringify(sa.passage ?? null) !== JSON.stringify(sb.passage ?? null)
    ) {
      return false;
    }
  }
  return true;
};

const rubricSnapshotKey = (rubric: Rubric | undefined): string =>
  rubric
    ? JSON.stringify([
        rubric.id,
        rubric.title,
        rubric.description ?? '',
        rubric.criteria.map((c) => [
          c.id,
          c.name,
          c.description ?? '',
          c.levels.map((l) => [l.id, l.label, l.points, l.description ?? '']),
        ]),
      ])
    : '';

const recordingKey = (recording: QuizQuestion['recording']): string =>
  recording
    ? `${recording.prepSeconds}|${recording.limitSeconds}|${recording.prepExpiry}|${recording.takeLimit ?? 'null'}|${recording.mode ?? ''}|${recording.explainAloud ?? ''}|${recording.review ?? ''}|${JSON.stringify(recording.startingPage ?? null)}`
    : '';

const targetIdsKey = (targets: QuestionTargetTag[] | undefined): string =>
  (targets ?? []).map((t) => t.id).join('|');

const questionsEqual = (a: QuizQuestion[], b: QuizQuestion[]): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const qa = a[i];
    const qb = b[i];
    if (
      qa.id !== qb.id ||
      qa.text !== qb.text ||
      qa.type !== qb.type ||
      qa.correctAnswer !== qb.correctAnswer ||
      (qa.alternateAnswers ?? []).join('\n') !==
        (qb.alternateAnswers ?? []).join('\n') ||
      JSON.stringify(qa.blankAlternates ?? []) !==
        JSON.stringify(qb.blankAlternates ?? []) ||
      qa.timeLimit !== qb.timeLimit ||
      (qa.points ?? 1) !== (qb.points ?? 1) ||
      (qa.allowPartialCredit === true) !== (qb.allowPartialCredit === true) ||
      (qa.keepOptionOrder === true) !== (qb.keepOptionOrder === true) ||
      (qa.partGroup ?? '') !== (qb.partGroup ?? '') ||
      (qa.needsPartA === true) !== (qb.needsPartA === true) ||
      qa.orderingCredit !== qb.orderingCredit ||
      qa.selectCount !== qb.selectCount ||
      (qa.optionOrder ?? []).join() !== (qb.optionOrder ?? []).join() ||
      qa.incorrectAnswers.length !== qb.incorrectAnswers.length ||
      (qa.placeholder ?? '') !== (qb.placeholder ?? '') ||
      (qa.sourceLabel ?? '') !== (qb.sourceLabel ?? '') ||
      (qa.minWords ?? 0) !== (qb.minWords ?? 0) ||
      (qa.maxWords ?? 0) !== (qb.maxWords ?? 0) ||
      (qa.enforceWordLimit === true) !== (qb.enforceWordLimit === true) ||
      (qa.noSpellCheck === true) !== (qb.noSpellCheck === true) ||
      (qa.teacherScored === true) !== (qb.teacherScored === true) ||
      qa.answerKeyboard !== qb.answerKeyboard ||
      (qa.paperBoxSize ?? '') !== (qb.paperBoxSize ?? '') ||
      (qa.paperBoxStyle ?? '') !== (qb.paperBoxStyle ?? '') ||
      (qa.stimulusIds ?? []).join('|') !== (qb.stimulusIds ?? []).join('|') ||
      JSON.stringify(qa.passageRef ?? null) !==
        JSON.stringify(qb.passageRef ?? null) ||
      (qa.modifiedStimulusIds ?? []).join('|') !==
        (qb.modifiedStimulusIds ?? []).join('|') ||
      JSON.stringify(qa.categories ?? []) !==
        JSON.stringify(qb.categories ?? []) ||
      (qa.orderingImages ?? []).join('|') !==
        (qb.orderingImages ?? []).join('|') ||
      JSON.stringify(qa.answerImages ?? []) !==
        JSON.stringify(qb.answerImages ?? []) ||
      JSON.stringify(qa.matchingTermImages ?? []) !==
        JSON.stringify(qb.matchingTermImages ?? []) ||
      JSON.stringify(qa.imageOnlyAnswers ?? []) !==
        JSON.stringify(qb.imageOnlyAnswers ?? []) ||
      targetIdsKey(qa.targets) !== targetIdsKey(qb.targets) ||
      (qa.explanation ?? '') !== (qb.explanation ?? '') ||
      (qa.modifiedText ?? '') !== (qb.modifiedText ?? '') ||
      JSON.stringify(qa.promptAudio ?? null) !==
        JSON.stringify(qb.promptAudio ?? null) ||
      JSON.stringify(qa.modifiedPromptAudio ?? null) !==
        JSON.stringify(qb.modifiedPromptAudio ?? null) ||
      JSON.stringify(qa.optionExplanations ?? {}) !==
        JSON.stringify(qb.optionExplanations ?? {}) ||
      qa.dok !== qb.dok ||
      (qa.rubricId ?? '') !== (qb.rubricId ?? '') ||
      (qa.rubricVisibleToStudents === true) !==
        (qb.rubricVisibleToStudents === true) ||
      recordingKey(qa.recording) !== recordingKey(qb.recording) ||
      rubricSnapshotKey(qa.rubricSnapshot) !==
        rubricSnapshotKey(qb.rubricSnapshot) ||
      rubricSnapshotKey(qa.modifiedRubricSnapshot) !==
        rubricSnapshotKey(qb.modifiedRubricSnapshot) ||
      level2Key(qa.modifiedLevel2) !== level2Key(qb.modifiedLevel2) ||
      (qa.modifiedRubricId ?? '') !== (qb.modifiedRubricId ?? '') ||
      (qa.extraPickScoring === true) !== (qb.extraPickScoring === true) ||
      JSON.stringify(qa.calc ?? null) !== JSON.stringify(qb.calc ?? null)
    ) {
      return false;
    }
    for (let j = 0; j < qa.incorrectAnswers.length; j++) {
      if (qa.incorrectAnswers[j] !== qb.incorrectAnswers[j]) return false;
    }
    const aDistractors = qa.matchingDistractors ?? [];
    const bDistractors = qb.matchingDistractors ?? [];
    if (aDistractors.length !== bDistractors.length) return false;
    for (let j = 0; j < aDistractors.length; j++) {
      if (aDistractors[j] !== bDistractors[j]) return false;
    }
    if (blankTypeKey(qa) !== blankTypeKey(qb)) return false;
  }
  return true;
};

const blankTypeKey = (q: QuizQuestion): string =>
  JSON.stringify([
    q.blankType ?? 'typed',
    q.blankChoices ?? [],
    q.wordBank ?? [],
    q.wordBankReuse === true,
  ]);

const bankSlotsEqual = (a: QuizBankSlot[], b: QuizBankSlot[]): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const sa = a[i];
    const sb = b[i];
    if (
      sa.id !== sb.id ||
      sa.bankId !== sb.bankId ||
      (sa.syncGroupId ?? '') !== (sb.syncGroupId ?? '') ||
      sa.mode !== sb.mode ||
      (sa.dealing ?? 'random') !== (sb.dealing ?? 'random') ||
      (sa.count ?? 0) !== (sb.count ?? 0) ||
      (sa.points ?? 1) !== (sb.points ?? 1) ||
      (sa.targetFilter ?? []).join('|') !== (sb.targetFilter ?? []).join('|') ||
      (sa.dokFilter ?? []).join('|') !== (sb.dokFilter ?? []).join('|') ||
      (sa.stimulusIds ?? []).join('|') !== (sb.stimulusIds ?? []).join('|')
    ) {
      return false;
    }
  }
  return true;
};

const orderEqual = (a: QuizOrderEntry[], b: QuizOrderEntry[]): boolean =>
  a.length === b.length &&
  a.every((e, i) => e.kind === b[i].kind && e.id === b[i].id);

export const QuizEditorModal: React.FC<QuizEditorModalProps> = ({
  hasScannedResponses = false,
  rescoredAssignmentCount = 0,
  isOpen,
  quiz,
  bankApi,
  onClose,
  onSave,
  folders,
  folderId,
  onFolderChange,
  behavior: behaviorSeed,
  mode = 'quiz',
  bankTargets,
  onBankTargetsChange,
  bankTargetsDirty = false,
  aiAllowed,
  metadata,
  autosave = true,
  answerKeyFill,
  aiTimeLimits,
  asPage,
}) => {
  const { t } = useTranslation();
  const { canAccessFeature } = useAuth();
  const isBank = mode === 'bank';
  const aiEnabled =
    aiAllowed ??
    (canAccessFeature('gemini-functions') && canAccessFeature('quiz'));
  const readAloudAvailable = canAccessFeature('quiz-read-aloud');
  const [targetPickerOpen, setTargetPickerOpen] = useState(false);
  const [keyFillOpen, setKeyFillOpen] = useState(false);
  const openKeyFill = useCallback(() => setKeyFillOpen(true), [setKeyFillOpen]);

  const editorState = useQuizEditorState({
    quiz,
    inheritedTargets: isBank ? bankTargets : undefined,
    aiTimeLimits,
  });

  const {
    title,
    setTitle,
    questions,
    stimuli,
    language,
    setLanguage,
    saving,
    setSaving,
    setError,
    originalTitle,
    originalQuestions,
    originalStimuli,
    originalLanguage,
    bankSlots,
    order,
    originalBankSlots,
    originalOrder,
    sections,
    originalSections,
    selectedQuestion,
    selectedSlot,
    detailOpen,
    closeDetail,
  } = editorState;

  const { ledger, saving: promptAudioSaving } = usePromptAudioTakeCleanup({
    questions,
    stimuli,
    bankSlots,
  });
  const editorBankApi = useMemo<QuizEditorBankApi | undefined>(
    () =>
      bankApi && {
        ...bankApi,
        appendQuestionsToBank: (...args) => {
          ledger.keep(args);
          return bankApi.appendQuestionsToBank(...args);
        },
      },
    [bankApi, ledger]
  );

  const [editorTab, setEditorTab] = useState<
    'questions' | 'stimuli' | 'languages'
  >('questions');
  const translationAvailable = canAccessFeature('quiz-translation');
  const translationBlockedByBank = (quiz?.bankSlots?.length ?? 0) > 0;
  const translations = useQuizTranslations(quiz ?? null, metadata ?? null);
  const [selectedLocale, setSelectedLocale] = useState<string | null>(null);
  const [selectedTranslationQuestionId, setSelectedTranslationQuestionId] =
    useState<string | null>(null);
  const [translationDetailOpen, setTranslationDetailOpen] = useState(false);
  const openTranslationQuestion = useCallback((id: string) => {
    setSelectedTranslationQuestionId(id);
    setTranslationDetailOpen(true);
  }, []);
  const [behavior, setBehavior] = useState<QuizBehaviorSettings>(
    () => behaviorSeed ?? DEFAULT_QUIZ_BEHAVIOR
  );

  const [seededQuizId, setSeededQuizId] = useState(quiz?.id);
  if (seededQuizId !== quiz?.id) {
    setSeededQuizId(quiz?.id);
    setBehavior(behaviorSeed ?? DEFAULT_QUIZ_BEHAVIOR);
  }

  const isDirty = useMemo(
    () =>
      title !== originalTitle ||
      language !== originalLanguage ||
      !(
        questions === originalQuestions ||
        questionsEqual(questions, originalQuestions)
      ) ||
      !(
        stimuli === originalStimuli || stimuliEqual(stimuli, originalStimuli)
      ) ||
      !(
        bankSlots === originalBankSlots ||
        bankSlotsEqual(bankSlots, originalBankSlots)
      ) ||
      !(order === originalOrder || orderEqual(order, originalOrder)) ||
      !(
        sections === originalSections ||
        JSON.stringify(sections) === JSON.stringify(originalSections)
      ) ||
      bankTargetsDirty ||
      translations.hasUnsavedChanges,
    [
      bankTargetsDirty,
      translations.hasUnsavedChanges,
      title,
      originalTitle,
      language,
      originalLanguage,
      questions,
      originalQuestions,
      stimuli,
      originalStimuli,
      bankSlots,
      originalBankSlots,
      order,
      originalOrder,
      sections,
      originalSections,
    ]
  );

  const incompleteNotice = useMemo(
    () =>
      quizIncompleteReason(
        { title, questions, bankSlots, order, sections },
        isBank
      ),
    [title, questions, bankSlots, order, sections, isBank]
  );

  const draftToken = useMemo(
    () => [
      title,
      language,
      questions,
      stimuli,
      bankSlots,
      order,
      sections,
      bankTargetsDirty,
      translations.editCount,
      translations.hasUnsavedChanges,
    ],
    [
      title,
      language,
      questions,
      stimuli,
      bankSlots,
      order,
      sections,
      bankTargetsDirty,
      translations.editCount,
      translations.hasUnsavedChanges,
    ]
  );

  const persistDraft = useCallback(async () => {
    if (!quiz) return;
    if (!autosave && incompleteNotice) {
      setError(incompleteNotice);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const heldBack = await translations.saveAll();
      const cleanQuestions = sanitizeStimulusPointers(
        questions.map(withoutBlankOptionKeys),
        stimuli
      );
      const cleanSlots = sanitizeStimulusPointers(bankSlots, stimuli);
      const cleanOrder = quizOrder({
        questions: cleanQuestions,
        bankSlots: cleanSlots,
        order,
        sections,
      });
      const placedSections = new Set(
        cleanOrder.filter((e) => e.kind === 'section').map((e) => e.id)
      );
      const cleanSections = sections.filter((s) => placedSections.has(s.id));
      const saved: QuizData = {
        ...quiz,
        title: title.trim(),
        questions: cleanQuestions,
        ...(stimuli.length > 0 ? { stimuli } : { stimuli: undefined }),
        ...(language ? { language } : { language: undefined }),
        ...(cleanSlots.length > 0
          ? { bankSlots: cleanSlots }
          : { bankSlots: undefined }),
        ...(bankSlots.length > 0 || cleanSections.length > 0
          ? { order: cleanOrder }
          : { order: undefined }),
        ...(cleanSections.length > 0
          ? { sections: cleanSections }
          : { sections: undefined }),
        updatedAt: Date.now(),
      };
      promptAudioSaving(saved);
      await onSave(saved, isBank ? DEFAULT_QUIZ_BEHAVIOR : behavior);
      if (heldBack) throw new Error(t(heldBack));
      if (!autosave) onClose();
    } finally {
      setSaving(false);
    }
  }, [
    quiz,
    autosave,
    incompleteNotice,
    onClose,
    translations,
    questions,
    stimuli,
    bankSlots,
    order,
    sections,
    title,
    language,
    behavior,
    isBank,
    onSave,
    setSaving,
    setError,
    promptAudioSaving,
    t,
  ]);

  const oversized = isBank && questions.length > QUESTION_BANK_SIZE_WARN;
  const servedCount = quizServedQuestionCount({ questions, bankSlots });
  const subtitle = useMemo(
    () => (
      <span className="inline-flex items-center gap-2">
        <span>
          {servedCount} {servedCount === 1 ? 'question' : 'questions'}
        </span>
        {hasScannedResponses && (
          <StatusBadge tone="warn" size="xs" uppercase={false} role="status">
            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
            Students have scanned answers on this test. Changing a choice can
            mark correct answers wrong.
          </StatusBadge>
        )}
        {oversized && (
          <StatusBadge tone="warn" role="status">
            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
            Over {QUESTION_BANK_SIZE_WARN}. Consider splitting this bank.
          </StatusBadge>
        )}
      </span>
    ),
    [servedCount, oversized, hasScannedResponses]
  );
  const headerExtras = useMemo(
    () =>
      folders && onFolderChange ? (
        <FolderSelectField
          variant="header"
          folders={folders}
          value={folderId ?? null}
          onChange={onFolderChange}
          anchor={tourTypeAttr('quiz-editor.folder', 'quiz')}
        />
      ) : null,
    [folders, folderId, onFolderChange]
  );
  const bankTargetsStrip = isBank ? (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <SectionLabel
          as="span"
          tracking="wider"
          block={false}
          className="inline-flex items-center gap-1"
        >
          <Target className="h-3 w-3" aria-hidden="true" />
          Bank targets
        </SectionLabel>
        {bankTargets && bankTargets.length > 0 && (
          <TargetChips
            targets={bankTargets}
            onRemove={
              onBankTargetsChange
                ? (id) =>
                    onBankTargetsChange(bankTargets.filter((t) => t.id !== id))
                : undefined
            }
          />
        )}
        {onBankTargetsChange && (
          <Button
            type="button"
            onClick={() => setTargetPickerOpen(true)}
            {...tourTypeAttr('quiz-editor.bank-targets-add', 'quiz')}
            variant="outline"
            textCase="sentence"
            size="xs"
          >
            <Plus className="h-3 w-3" aria-hidden="true" />
            Add
          </Button>
        )}
      </div>
      <p className="text-xxs text-slate-500">Applies to every question.</p>
    </div>
  ) : undefined;

  if (!quiz) return null;

  const editorTabs = (['questions', 'stimuli', 'languages'] as const).filter(
    (tab) =>
      (!isBank || tab === 'questions' || tab === 'stimuli') &&
      (tab !== 'languages' || translationAvailable || readAloudAvailable)
  );
  const resolvedTab = editorTabs.includes(editorTab) ? editorTab : 'questions';
  const activeTab = resolvedTab;
  const phoneDetail = {
    backLabel: 'Questions',
    ...(activeTab === 'languages'
      ? {
          open: translationDetailOpen,
          onBack: () => setTranslationDetailOpen(false),
        }
      : {
          open:
            activeTab === 'questions' &&
            detailOpen &&
            Boolean(selectedQuestion ?? selectedSlot),
          onBack: closeDetail,
        }),
  };

  return (
    <PromptAudioTakesContext value={ledger}>
      <EditorWorkspace
        headerAccent={LIBRARY_HEADER_ACCENTS.quiz}
        key={quiz.id}
        isOpen={isOpen}
        title={title}
        onTitleChange={setTitle}
        titlePlaceholder={isBank ? 'Bank title' : 'Quiz title'}
        tourScope="quiz"
        headerExtras={headerExtras}
        subtitle={subtitle}
        isDirty={isDirty}
        isSaving={saving}
        onSave={persistDraft}
        autosave={autosave ? { draftToken, resetKey: quiz?.id } : undefined}
        incompleteNotice={incompleteNotice}
        onClose={onClose}
        saveLabel={isBank ? 'Save Bank' : 'Save Quiz'}
        saveAnchor={tourTypeAttr('editor.save', 'quiz')}
        asPage={asPage}
        phoneDetail={phoneDetail}
        contextPane={
          <div className="flex flex-col h-full">
            <EditorTabs
              ariaLabel="Quiz editor sections"
              value={activeTab}
              onChange={setEditorTab}
              tabs={editorTabs.map((tab) => {
                const disabled =
                  tab === 'languages' &&
                  translationBlockedByBank &&
                  !readAloudAvailable;
                return {
                  key: tab,
                  label:
                    tab === 'languages'
                      ? t('quizTranslation.editor.tab')
                      : tab.charAt(0).toUpperCase() + tab.slice(1),
                  anchor: EDITOR_TAB_ANCHORS[tab],
                  disabled,
                  title: disabled
                    ? t('quizTranslation.editor.disabled.bankSlots')
                    : undefined,
                };
              })}
            />

            {activeTab === 'questions' ? (
              <QuizEditorContextPane
                state={editorState}
                aiEnabled={aiEnabled}
                bankApi={isBank ? undefined : editorBankApi}
                titleSlot={bankTargetsStrip}
                inheritedTargets={isBank ? bankTargets : undefined}
                allowSections={!isBank}
                onAddAnswerKey={
                  answerKeyFill && !isBank ? openKeyFill : undefined
                }
                rescoredAssignmentCount={
                  isBank ? undefined : rescoredAssignmentCount
                }
              />
            ) : activeTab === 'stimuli' ? (
              <StimulusManagerPanel
                state={editorState}
                readAloudAvailable={readAloudAvailable}
                calculatorAvailable={canAccessFeature(
                  'quiz-calculator-stimulus'
                )}
                wordBankAvailable={canAccessFeature('quiz-word-bank')}
              />
            ) : (
              <>
                {readAloudAvailable && (
                  <div className="px-5 py-4 bg-white border-b border-slate-200 shrink-0">
                    <QuizLanguageField
                      value={language}
                      onChange={setLanguage}
                    />
                  </div>
                )}
                {translationAvailable && !translationBlockedByBank && (
                  <QuizLanguagesContextPane
                    quiz={quiz}
                    metadata={metadata ?? null}
                    api={translations}
                    selectedLocale={selectedLocale}
                    onSelectLocale={setSelectedLocale}
                    selectedQuestionId={selectedTranslationQuestionId}
                    onSelectQuestion={openTranslationQuestion}
                  />
                )}
              </>
            )}
          </div>
        }
        detailPane={
          activeTab === 'questions' ? (
            <QuizEditorDetailPane
              state={editorState}
              aiEnabled={aiEnabled}
              bankApi={isBank ? undefined : editorBankApi}
              allowSections={!isBank}
            />
          ) : activeTab === 'languages' ? (
            translationAvailable && !translationBlockedByBank ? (
              <QuizLanguagesDetailPane
                quiz={quiz}
                api={translations}
                selectedLocale={selectedLocale}
                onSelectLocale={setSelectedLocale}
                selectedQuestionId={selectedTranslationQuestionId}
                onSelectQuestion={openTranslationQuestion}
              />
            ) : null
          ) : null
        }
        overlay={
          <>
            <QuizAiOverlay state={editorState} />
            {keyFillOpen && answerKeyFill && (
              <AnswerKeyFillModal
                quiz={{ ...quiz, title, questions }}
                onApply={(result) => {
                  const filled = new Set(result.filled);
                  for (const q of result.questions) {
                    if (!filled.has(q.id)) continue;
                    editorState.updateQuestion(q.id, {
                      correctAnswer: q.correctAnswer,
                      incorrectAnswers: q.incorrectAnswers,
                      needsKey: undefined,
                    });
                  }
                }}
                onPickFromDrive={answerKeyFill.onPickFromDrive}
                onClose={() => setKeyFillOpen(false)}
                onError={answerKeyFill.onError}
              />
            )}
            {targetPickerOpen && onBankTargetsChange && (
              <TargetPicker
                open
                initial={bankTargets ?? []}
                title="Bank targets"
                onApply={(tags) => {
                  const seen = new Set((bankTargets ?? []).map((t) => t.id));
                  onBankTargetsChange([
                    ...(bankTargets ?? []),
                    ...tags.filter((t) => !seen.has(t.id)),
                  ]);
                  setTargetPickerOpen(false);
                }}
                onClose={() => setTargetPickerOpen(false)}
              />
            )}
          </>
        }
      />
    </PromptAudioTakesContext>
  );
};
