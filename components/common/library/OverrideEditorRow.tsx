/**
 * OverrideEditorRow — per-selected-student accommodation row for the M17
 * individual-assignment override editor (spec §5 B2, Decision 16).
 *
 * Collapsed: a chip strip summarizing the student's active overrides.
 * Expanded: a compact grid of controls — time multiplier, tab-warning
 * threshold, per-student window shift, and (quiz only) question subset,
 * per-question MC-option hider, and rubric swap. Emits a `StudentOverride`
 * via `onChange`; the parent (B1 picker / B3 assign flow) owns persistence.
 *
 * Reference cloned: `RubricScoringPanel`/`RubricBuilderPanel` (M12) for the
 * per-criterion/per-question row layout and light-surface card treatment.
 */

import React, { useContext, useId, useMemo, useState } from 'react';
import { MathText } from '@/components/common/MathText';
import { languageDisplayLabel } from '@/utils/languageDisplayLabel';
import { useTranslation } from 'react-i18next';
import { ChevronDown, ChevronRight, ChevronUp, Copy } from 'lucide-react';
import type { Rubric, StudentOverride } from '@/types';
import { tourAttr } from '@/config/tourAnchors';
import { summarizeOverride } from '@/utils/studentOverrideSummary';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { AuthContext } from '@/context/AuthContextValue';
import { isAppLocale } from '@/utils/isAppLocale';
import {
  TAB_AWAY_LIMIT_MAX_SECONDS,
  TAB_AWAY_LIMIT_MIN_SECONDS,
  clampTabAwaySeconds,
} from '@/utils/tabAwayLimit';
import { QUIZ_TRANSLATION_LANGUAGES } from '@/config/quizTranslation';
import {
  PAGE_PROTECTIONS_FEATURE,
  SCHOOL_PROFILE_FEATURE,
} from '@/utils/pageProtections';
import { useQuizTranslationSettings } from '@/hooks/useQuizTranslationSettings';
import { dictationLocaleFor } from '@/utils/speechToText/languages';
import { SectionLabel } from '@/components/common/SectionLabel';

export interface OverrideEditorQuestionOption {
  id: string;
  text: string;
  isCorrect: boolean;
}

/**
 * A question the override editor can target. `options` present ⇒ MC (hider
 * applies). `isWritten` true ⇒ free-response (rubric swap applies). A question
 * with neither (FIB/Matching/Ordering) is only selectable in the bare
 * question-subset picker — no per-question hider or rubric swap (F2 fix).
 */
export interface OverrideEditorQuestion {
  id: string;
  label: string;
  options?: OverrideEditorQuestionOption[];
  isWritten?: boolean;
}

export interface OverrideEditorPeer {
  id: string;
  name: string;
  override: StudentOverride;
}

export interface OverrideEditorRowProps {
  studentName: string;
  override: StudentOverride;
  onChange: (next: StudentOverride) => void;
  /** Quiz-only fields (subset picker, option hider, rubric swap, tab warning) render only when true. */
  quizMode?: boolean;
  /** Flashcards Check: tab rules, a card subset (`questions` are the cards) and fewer answer choices. */
  flashcardsMode?: boolean;
  /** Flashcards only. Shows "Answer choices" when the Check's Test uses multiple choice. */
  answerChoicesAvailable?: boolean;
  questions?: OverrideEditorQuestion[];
  rubrics?: Rubric[];
  /** Other selected students eligible for "Copy overrides from". */
  peers?: OverrideEditorPeer[];
  defaultExpanded?: boolean;
  /** Quiz only. Shows the "Read aloud" checkbox; the host resolves the 'quiz-read-aloud' gate. */
  readAloudAvailable?: boolean;
  /** Quiz, Writing and the roster only. Shows "Speech to text"; the host resolves the 'speech-to-text' gate. */
  speechToTextAvailable?: boolean;
  /** Quiz and Video Activity only; the row also needs the focus-sessions flag. */
  pageProtectionsAvailable?: boolean;
  /** Writing only. Shows "Spelling help" (D22). */
  writingMode?: boolean;
  /** Set false on standing-default surfaces (e.g. roster accommodations) where openAt/closeAt are absolute timestamps that must never be copied onto future assignments. */
  allowWindowShift?: boolean;
  /** Controlled open state; uncontrolled when omitted. */
  expanded?: boolean;
  onExpandedChange?: (next: boolean) => void;
  /** Extra read-only chips after the override summary (e.g. "Skipped"). */
  extraChips?: string[];
  /** Rendered at the end of the open body. */
  footer?: React.ReactNode;
  /** 'card' is the assign stepper's row: rounded-xl, slate chips, "No changes". 'row' is a hairline row with a plain-text summary. */
  appearance?: 'default' | 'card' | 'row';
  /** Rendered beside the row's header button, e.g. a remove button. */
  trailing?: React.ReactNode;
}

/** `labelKey`/`labelDefault` are absent for the bare multiplier units (1.5x, 2x), which read the same in every locale. */
const TIME_MULTIPLIER_OPTIONS: Array<{
  id: string;
  labelKey?: string;
  labelDefault?: string;
  value: StudentOverride['timeMultiplier'];
}> = [
  {
    id: 'none',
    labelKey: 'studentOverride.timeMultiplierNone',
    labelDefault: 'None',
    value: undefined,
  },
  { id: '1.5x', value: 1.5 },
  { id: '2x', value: 2 },
  {
    id: 'unlimited',
    labelKey: 'studentOverride.timeMultiplierUnlimited',
    labelDefault: 'Unlimited',
    value: 'unlimited',
  },
];

const timeMultiplierOptionById = (id: string) =>
  TIME_MULTIPLIER_OPTIONS.find((opt) => opt.id === id);
const timeMultiplierIdForValue = (
  value: StudentOverride['timeMultiplier']
): string =>
  TIME_MULTIPLIER_OPTIONS.find((opt) => opt.value === value)?.id ?? 'none';

/** ms epoch <-> `<input type="datetime-local">` value (local time, no seconds). */
const msToLocalInputValue = (ms: number | undefined): string => {
  if (!ms) return '';
  const d = new Date(ms);
  const tzOffsetMs = d.getTimezoneOffset() * 60_000;
  return new Date(ms - tzOffsetMs).toISOString().slice(0, 16);
};
const localInputValueToMs = (value: string): number | undefined => {
  if (!value) return undefined;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : undefined;
};

export const OverrideEditorRow: React.FC<OverrideEditorRowProps> = ({
  studentName,
  override,
  onChange,
  quizMode = false,
  flashcardsMode = false,
  answerChoicesAvailable = false,
  questions = [],
  rubrics = [],
  peers = [],
  defaultExpanded = false,
  readAloudAvailable = false,
  speechToTextAvailable = false,
  pageProtectionsAvailable = false,
  writingMode = false,
  allowWindowShift = true,
  expanded: expandedProp,
  onExpandedChange,
  extraChips = [],
  footer,
  appearance = 'default',
  trailing,
}) => {
  const card = appearance === 'card';
  const row = appearance === 'row';
  const { t } = useTranslation();
  // Read via context so a provider-less host denies instead of throwing.
  const authContext = useContext(AuthContext);
  const translationAvailable =
    authContext?.canAccessFeature?.('quiz-translation') === true;
  const tabAwayTimerOn =
    authContext?.canAccessFeature?.('tab-away-timer') === true;
  const pageProtectionsOn =
    pageProtectionsAvailable &&
    authContext?.canAccessFeature?.(PAGE_PROTECTIONS_FEATURE) === true;
  const schoolProfileOn =
    pageProtectionsAvailable &&
    authContext?.canAccessFeature?.(SCHOOL_PROFILE_FEATURE) === true;
  const { languages: enabledLanguages } =
    useQuizTranslationSettings(translationAvailable);
  // A student already on a now-disabled code must still render their choice.
  const languageOptions = useMemo(() => {
    const codes = new Set(enabledLanguages.map((l) => l.code));
    if (override.language) codes.add(override.language);
    return QUIZ_TRANSLATION_LANGUAGES.filter((l) => codes.has(l.code));
  }, [enabledLanguages, override.language]);
  const [expandedState, setExpandedState] = useState(defaultExpanded);
  const expanded = expandedProp ?? expandedState;
  const setExpanded = onExpandedChange ?? setExpandedState;
  const [copySourceId, setCopySourceId] = useState('');
  const tabWarningInputId = useId();
  const tabAwayInputId = useId();
  // Per-question ids, so each rubric select is named by its own question.
  const rubricSelectIdBase = useId();

  // Quiz and Flashcards share the tab rules and the subset picker.
  const tabRules = quizMode || flashcardsMode;
  const totalQuestions = tabRules ? questions.length : undefined;
  const chips = [
    ...summarizeOverride(override, t, {
      totalQuestions,
      subsetOf: flashcardsMode ? 'cards' : 'questions',
    }),
    ...extraChips,
  ];

  const patch = (next: Partial<StudentOverride>) =>
    onChange({ ...override, ...next });

  const handleCopy = () => {
    const source = peers.find((p) => p.id === copySourceId);
    if (!source) return;
    // Deep clone so the two rows never share nested references.
    onChange(structuredClone(source.override));
  };

  const isQuestionIncluded = (qId: string) =>
    !override.questionIds || override.questionIds.includes(qId);

  const toggleQuestion = (qId: string) => {
    const base = override.questionIds ?? questions.map((q) => q.id);
    const next = base.includes(qId)
      ? base.filter((id) => id !== qId)
      : [...base, qId];
    patch({ questionIds: next.length === questions.length ? undefined : next });
  };

  const toggleHiddenOption = (
    question: OverrideEditorQuestion,
    option: OverrideEditorQuestionOption
  ) => {
    // Never allow hiding the correct answer — enforced here regardless of UI state.
    if (option.isCorrect) return;
    const current = override.hiddenOptionIdsByQuestion ?? {};
    const forQuestion = current[question.id] ?? [];
    const nextForQuestion = forQuestion.includes(option.id)
      ? forQuestion.filter((id) => id !== option.id)
      : [...forQuestion, option.id];
    const nextMap = { ...current };
    if (nextForQuestion.length === 0) delete nextMap[question.id];
    else nextMap[question.id] = nextForQuestion;
    patch({
      hiddenOptionIdsByQuestion:
        Object.keys(nextMap).length > 0 ? nextMap : undefined,
    });
  };

  const setRubricOverride = (
    questionId: string,
    value: Rubric | 'points' | undefined
  ) => {
    const current = { ...(override.rubricOverrideByQuestion ?? {}) };
    if (value === undefined) delete current[questionId];
    else if (value === 'points') current[questionId] = 'points';
    // Deep clone: the stored value is a RubricSnapshot, so it must not alias
    // the live library rubric and drift when that rubric is later edited.
    else current[questionId] = structuredClone(value);
    patch({
      rubricOverrideByQuestion:
        Object.keys(current).length > 0 ? current : undefined,
    });
  };

  const writtenQuestions = questions.filter((q) => q.isWritten);
  const mcQuestions = questions.filter((q) => !!q.options);

  const header = row ? (
    <button
      type="button"
      onClick={() => setExpanded(!expanded)}
      aria-expanded={expanded}
      {...tourAttr('override-row.toggle')}
      className="flex min-w-0 flex-1 items-center gap-3 py-2.5 text-left"
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold text-slate-800">
          {studentName}
        </span>
        <span className="block truncate text-xs text-slate-500">
          {chips.length > 0
            ? chips.join(', ')
            : t('studentOverride.noAccommodations', 'No accommodations')}
        </span>
      </span>
      {expanded ? (
        <ChevronUp className="h-4 w-4 shrink-0 text-slate-400" />
      ) : (
        <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
      )}
    </button>
  ) : null;

  return (
    <div
      className={
        row
          ? ''
          : card
            ? 'rounded-xl border border-slate-200 bg-white'
            : 'rounded-lg border border-slate-200 bg-white'
      }
    >
      {row ? (
        <div className="flex items-center gap-1">
          {header}
          {trailing}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
          {...tourAttr('override-row.toggle')}
          className={
            card
              ? 'w-full flex items-center justify-between gap-3 px-3 py-2.5 text-left'
              : 'w-full flex items-center justify-between gap-2 px-3 py-2 text-left'
          }
        >
          <span className="min-w-0 flex-1">
            <span
              className={
                card
                  ? 'block text-sm font-bold text-slate-800 truncate'
                  : 'block text-sm font-semibold text-slate-900 truncate'
              }
            >
              {studentName}
            </span>
            {chips.length > 0 ? (
              <span
                className={
                  card
                    ? 'flex flex-wrap gap-1.5 mt-1'
                    : 'flex flex-wrap gap-1 mt-1'
                }
              >
                {chips.map((chip) => (
                  <span
                    key={chip}
                    className={
                      card
                        ? // allow-chip: brand tint outside cards
                          'inline-flex items-center rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700'
                        : 'inline-flex items-center rounded-full bg-brand-blue-lighter/30 px-2 py-0.5 text-xs font-semibold text-brand-blue-dark'
                    }
                  >
                    {chip}
                  </span>
                ))}
              </span>
            ) : card ? (
              <span className="block text-xs text-slate-400 mt-1">
                {t('studentOverride.noChanges', 'No changes')}
              </span>
            ) : (
              <span className="block text-xs text-slate-500 mt-0.5">
                {t('studentOverride.noAccommodations', 'No accommodations')}
              </span>
            )}
          </span>
          {card ? (
            expanded ? (
              <ChevronDown className="w-4 h-4 shrink-0 text-slate-400" />
            ) : (
              <ChevronRight className="w-4 h-4 shrink-0 text-slate-400" />
            )
          ) : expanded ? (
            <ChevronUp className="w-4 h-4 shrink-0 text-slate-500" />
          ) : (
            <ChevronDown className="w-4 h-4 shrink-0 text-slate-500" />
          )}
        </button>
      )}

      {expanded && (
        <div
          className={
            row
              ? 'pb-3 pt-1 flex flex-col gap-3'
              : card
                ? 'px-3 py-3 border-t border-slate-100 flex flex-col gap-3'
                : 'px-3 pb-3 pt-1 border-t border-slate-100 flex flex-col gap-3'
          }
        >
          {peers.length > 0 && (
            <div className="flex items-center gap-2">
              <select
                value={copySourceId}
                onChange={(e) => setCopySourceId(e.target.value)}
                {...tourAttr('override-row.copy-source')}
                aria-label={t(
                  'studentOverride.copyFromLabel',
                  'Copy overrides from'
                )}
                className="flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-semibold text-slate-700"
              >
                <option value="">
                  {t('studentOverride.copyFromLabel', 'Copy overrides from')}…
                </option>
                {peers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleCopy}
                disabled={!copySourceId}
                {...tourAttr('override-row.copy')}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                <Copy className="w-3.5 h-3.5" />
                {t('studentOverride.copy', 'Copy')}
              </button>
            </div>
          )}

          <div>
            <SectionLabel as="span" size="xs" tracking="wider" block={false}>
              {t('studentOverride.timeMultiplier', 'Extended time')}
            </SectionLabel>
            <div className="mt-1">
              <SegmentedControl
                anchor={tourAttr('override-row.extended-time')}
                ariaLabel={t('studentOverride.timeMultiplier', 'Extended time')}
                value={timeMultiplierIdForValue(override.timeMultiplier)}
                onChange={(id) =>
                  patch({ timeMultiplier: timeMultiplierOptionById(id)?.value })
                }
                options={TIME_MULTIPLIER_OPTIONS.map((opt) => ({
                  value: opt.id,
                  label: opt.labelKey
                    ? t(opt.labelKey, opt.labelDefault ?? opt.id)
                    : opt.id,
                }))}
              />
            </div>
          </div>

          {pageProtectionsOn && (
            <div>
              <SectionLabel as="span" size="xs" tracking="wider" block={false}>
                {t('studentOverride.copyPastePrint', 'Copy, paste and print')}
              </SectionLabel>
              <div className="mt-1">
                <SegmentedControl
                  anchor={tourAttr('override-row.copy-paste-print')}
                  ariaLabel={t(
                    'studentOverride.copyPastePrint',
                    'Copy, paste and print'
                  )}
                  value={
                    override.blockCopyPaste === true
                      ? 'block'
                      : override.blockCopyPaste === false
                        ? 'allow'
                        : 'default'
                  }
                  onChange={(id) =>
                    patch({
                      blockCopyPaste:
                        id === 'block'
                          ? true
                          : id === 'allow'
                            ? false
                            : undefined,
                    })
                  }
                  options={[
                    {
                      value: 'default',
                      label: t('studentOverride.default', 'Default'),
                    },
                    {
                      value: 'block',
                      label: t('studentOverride.copyPastePrintBlock', 'Block'),
                    },
                    {
                      value: 'allow',
                      label: t('studentOverride.copyPastePrintAllow', 'Allow'),
                    },
                  ]}
                />
              </div>
            </div>
          )}

          {schoolProfileOn && (
            <SectionLabel
              size="xs"
              tracking="wider"
              block={false}
              className="inline-flex items-center gap-2"
            >
              <input
                type="checkbox"
                checked={override.skipSchoolProfile === true}
                {...tourAttr('override-row.any-browser')}
                onChange={(e) =>
                  patch({
                    skipSchoolProfile: e.target.checked ? true : undefined,
                  })
                }
              />
              {t('studentOverride.anyBrowser', 'Allow any browser')}
            </SectionLabel>
          )}

          {writingMode && (
            <SectionLabel
              size="xs"
              tracking="wider"
              block={false}
              className="inline-flex items-center gap-2"
            >
              <input
                type="checkbox"
                checked={override.spellingHelp === true}
                {...tourAttr('override-row.spelling-help')}
                onChange={(e) =>
                  patch({ spellingHelp: e.target.checked ? true : undefined })
                }
              />
              {t('studentOverride.spellingHelp', 'Spelling help')}
            </SectionLabel>
          )}

          {quizMode && readAloudAvailable && (
            <div>
              <SectionLabel
                size="xs"
                tracking="wider"
                block={false}
                className="inline-flex items-center gap-2"
              >
                <input
                  type="checkbox"
                  checked={override.readAloud === true}
                  {...tourAttr('override-row.read-aloud')}
                  onChange={(e) =>
                    patch({ readAloud: e.target.checked ? true : undefined })
                  }
                />
                {t('quizReadAloud.label', 'Read aloud')}
              </SectionLabel>
              <p className="mt-0.5 text-xs text-slate-500">
                {t('quizReadAloud.help', 'Signed-in students only.')}
              </p>
            </div>
          )}

          {speechToTextAvailable && (
            <div>
              <SectionLabel
                size="xs"
                tracking="wider"
                block={false}
                className="inline-flex items-center gap-2"
              >
                <input
                  type="checkbox"
                  checked={override.speechToText === true}
                  {...tourAttr('override-row.speech-to-text')}
                  onChange={(e) =>
                    patch({ speechToText: e.target.checked ? true : undefined })
                  }
                />
                {t('studentOverride.speechToText', 'Speech to text')}
              </SectionLabel>
              {override.speechToText === true &&
                override.language &&
                !dictationLocaleFor(override.language) && (
                  <p className="mt-0.5 text-xs text-slate-500">
                    {t(
                      'studentOverride.speechToTextLanguageNote',
                      'Not available in {{language}}. This student will dictate in English.',
                      { language: languageDisplayLabel(override.language) }
                    )}
                  </p>
                )}
            </div>
          )}

          {quizMode && translationAvailable && (
            <div>
              <SectionLabel size="xs" tracking="wider" block={false}>
                {t('studentOverride.language', 'Language')}
              </SectionLabel>
              <select
                value={override.language ?? ''}
                {...tourAttr('override-row.language')}
                onChange={(e) =>
                  patch({ language: e.target.value || undefined })
                }
                className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-800"
              >
                <option value="">
                  {t('quizTranslation.editor.english', 'English')}
                </option>
                {languageOptions.map((language) => (
                  <option key={language.code} value={language.code}>
                    {languageDisplayLabel(language.code)}
                  </option>
                ))}
              </select>
              <p className="mt-0.5 text-xs text-slate-500">
                {t('quizReadAloud.help', 'Signed-in students only.')}
              </p>
              {override.language && !isAppLocale(override.language) && (
                <p className="mt-0.5 text-xs text-slate-500">
                  {t('quizTranslation.editor.chromeNote')}
                </p>
              )}
            </div>
          )}

          {tabRules && (
            <div>
              <SectionLabel
                size="xs"
                tracking="wider"
                block={false}
                htmlFor={tabWarningInputId}
              >
                {t(
                  'studentOverride.tabWarningThreshold',
                  'Tab-warning threshold'
                )}
              </SectionLabel>
              <div className="mt-1 flex items-center gap-2">
                <input
                  id={tabWarningInputId}
                  {...tourAttr('override-row.tab-warning')}
                  type="number"
                  min={1}
                  disabled={override.tabWarningThreshold === 'off'}
                  value={
                    typeof override.tabWarningThreshold === 'number'
                      ? override.tabWarningThreshold
                      : ''
                  }
                  onChange={(e) => {
                    // `min` only gates form validation, so clamp here: a 0 or
                    // negative threshold would reach the live quiz session.
                    const n = Number.parseInt(e.target.value, 10);
                    patch({
                      tabWarningThreshold: Number.isFinite(n)
                        ? Math.max(1, n)
                        : undefined,
                    });
                  }}
                  placeholder={t('studentOverride.default', 'Default')}
                  className="w-20 rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-40"
                />
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                  <input
                    type="checkbox"
                    checked={override.tabWarningThreshold === 'off'}
                    {...tourAttr('override-row.tab-warning-off')}
                    onChange={(e) =>
                      patch({
                        tabWarningThreshold: e.target.checked
                          ? 'off'
                          : undefined,
                      })
                    }
                  />
                  {t('studentOverride.off', 'Off')}
                </label>
              </div>
            </div>
          )}

          {tabRules && tabAwayTimerOn && (
            <div>
              <SectionLabel
                size="xs"
                tracking="wider"
                block={false}
                htmlFor={tabAwayInputId}
              >
                {t(
                  'studentOverride.tabAwayLimit',
                  'Time allowed away (seconds)'
                )}
              </SectionLabel>
              <div className="mt-1 flex items-center gap-2">
                <input
                  id={tabAwayInputId}
                  {...tourAttr('override-row.tab-away')}
                  type="number"
                  min={TAB_AWAY_LIMIT_MIN_SECONDS}
                  max={TAB_AWAY_LIMIT_MAX_SECONDS}
                  disabled={override.tabAwayLimit === 'off'}
                  value={
                    typeof override.tabAwayLimit === 'number'
                      ? override.tabAwayLimit
                      : ''
                  }
                  onChange={(e) => {
                    const n = Number.parseInt(e.target.value, 10);
                    patch({
                      tabAwayLimit: Number.isFinite(n)
                        ? Math.min(TAB_AWAY_LIMIT_MAX_SECONDS, Math.max(1, n))
                        : undefined,
                    });
                  }}
                  onBlur={() => {
                    if (typeof override.tabAwayLimit === 'number')
                      patch({
                        tabAwayLimit: clampTabAwaySeconds(
                          override.tabAwayLimit
                        ),
                      });
                  }}
                  placeholder={t('studentOverride.default', 'Default')}
                  className="w-20 rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-semibold text-slate-700 disabled:opacity-40"
                />
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                  <input
                    type="checkbox"
                    checked={override.tabAwayLimit === 'off'}
                    {...tourAttr('override-row.tab-away-off')}
                    onChange={(e) =>
                      patch({
                        tabAwayLimit: e.target.checked ? 'off' : undefined,
                      })
                    }
                  />
                  {t('studentOverride.noAutoSubmit', 'No auto-submit')}
                </label>
              </div>
            </div>
          )}

          {allowWindowShift && (
            <div>
              <SectionLabel as="span" size="xs" tracking="wider" block={false}>
                {t('studentOverride.windowShift', 'Window shift')}
              </SectionLabel>
              <div className="mt-1 grid grid-cols-2 gap-2">
                <label className="text-xs text-slate-600">
                  {t('studentOverride.opensAt', 'Opens')}
                  <input
                    type="datetime-local"
                    value={msToLocalInputValue(override.openAt)}
                    {...tourAttr('override-row.window-open')}
                    onChange={(e) =>
                      patch({ openAt: localInputValueToMs(e.target.value) })
                    }
                    className="mt-0.5 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-700"
                  />
                </label>
                <label className="text-xs text-slate-600">
                  {t('studentOverride.closesAt', 'Closes')}
                  <input
                    type="datetime-local"
                    value={msToLocalInputValue(override.closeAt)}
                    {...tourAttr('override-row.window-close')}
                    onChange={(e) =>
                      patch({ closeAt: localInputValueToMs(e.target.value) })
                    }
                    className="mt-0.5 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs text-slate-700"
                  />
                </label>
              </div>
            </div>
          )}

          {flashcardsMode && answerChoicesAvailable && (
            <div>
              <SectionLabel as="span" size="xs" tracking="wider" block={false}>
                {t('studentOverride.answerChoices', 'Answer choices')}
              </SectionLabel>
              <div className="mt-1">
                <SegmentedControl
                  anchor={tourAttr('override-row.answer-choices')}
                  ariaLabel={t(
                    'studentOverride.answerChoices',
                    'Answer choices'
                  )}
                  value={String(override.answerChoices ?? 4)}
                  onChange={(id) =>
                    patch({
                      answerChoices:
                        id === '3' ? 3 : id === '2' ? 2 : undefined,
                    })
                  }
                  options={['4', '3', '2'].map((value) => ({
                    value,
                    label: value,
                  }))}
                />
              </div>
            </div>
          )}

          {tabRules && questions.length > 0 && (
            <div>
              <SectionLabel as="span" size="xs" tracking="wider" block={false}>
                {flashcardsMode
                  ? t('studentOverride.cardSubset', 'Card subset')
                  : t('studentOverride.questionSubset', 'Question subset')}
              </SectionLabel>
              <div className="mt-1 flex flex-col gap-1 max-h-40 overflow-y-auto">
                {questions.map((q) => (
                  <label
                    key={q.id}
                    className="flex items-center gap-2 text-xs text-slate-700"
                  >
                    <input
                      type="checkbox"
                      checked={isQuestionIncluded(q.id)}
                      {...tourAttr('override-row.question')}
                      onChange={() => toggleQuestion(q.id)}
                    />
                    <span className="truncate">{q.label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {quizMode && mcQuestions.length > 0 && (
            <div>
              <SectionLabel as="span" size="xs" tracking="wider" block={false}>
                {t('studentOverride.hideOptions', 'Hide answer options')}
              </SectionLabel>
              <div className="mt-1 flex flex-col gap-2">
                {mcQuestions.map((q) => (
                  <div key={q.id}>
                    <span className="block text-xs font-semibold text-slate-600 truncate">
                      {q.label}
                    </span>
                    <div className="flex flex-wrap gap-2 mt-0.5">
                      {(q.options ?? []).map((opt) => {
                        const hidden = (
                          override.hiddenOptionIdsByQuestion?.[q.id] ?? []
                        ).includes(opt.id);
                        return (
                          <label
                            key={opt.id}
                            className={`inline-flex items-center gap-1 text-xs ${
                              opt.isCorrect
                                ? 'text-slate-400'
                                : 'text-slate-700'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={hidden}
                              disabled={opt.isCorrect}
                              {...tourAttr('override-row.hidden-option')}
                              onChange={() => toggleHiddenOption(q, opt)}
                            />
                            <MathText text={opt.text} />
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {quizMode && writtenQuestions.length > 0 && (
            <div>
              <SectionLabel as="span" size="xs" tracking="wider" block={false}>
                {t('studentOverride.rubricSwap', 'Rubric swap')}
              </SectionLabel>
              <div className="mt-1 flex flex-col gap-1.5">
                {writtenQuestions.map((q) => {
                  const overrideValue =
                    override.rubricOverrideByQuestion?.[q.id];
                  const selectValue =
                    overrideValue === 'points'
                      ? 'points'
                      : overrideValue
                        ? overrideValue.id
                        : '';
                  // A stored snapshot whose source rubric is gone from the
                  // library (edited away, deleted, or copied from a peer) still
                  // needs an option, or the select would silently read
                  // "Default" while the override says otherwise.
                  const storedSnapshot =
                    overrideValue && overrideValue !== 'points'
                      ? overrideValue
                      : null;
                  const selectable =
                    storedSnapshot &&
                    !rubrics.some((r) => r.id === storedSnapshot.id)
                      ? [...rubrics, storedSnapshot]
                      : rubrics;
                  return (
                    <div
                      key={q.id}
                      className="flex items-center justify-between gap-2"
                    >
                      <label
                        htmlFor={`${rubricSelectIdBase}-${q.id}`}
                        className="text-xs text-slate-700 truncate flex-1"
                      >
                        {q.label}
                      </label>
                      <select
                        id={`${rubricSelectIdBase}-${q.id}`}
                        {...tourAttr('override-row.rubric')}
                        value={selectValue}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v === '') setRubricOverride(q.id, undefined);
                          else if (v === 'points')
                            setRubricOverride(q.id, 'points');
                          else
                            setRubricOverride(
                              q.id,
                              selectable.find((r) => r.id === v)
                            );
                        }}
                        className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700"
                      >
                        <option value="">
                          {t('studentOverride.rubricDefault', 'Default')}
                        </option>
                        <option value="points">
                          {t('studentOverride.rubricPoints', 'Points mode')}
                        </option>
                        {selectable.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.title}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {footer}
        </div>
      )}
    </div>
  );
};

export default OverrideEditorRow;
