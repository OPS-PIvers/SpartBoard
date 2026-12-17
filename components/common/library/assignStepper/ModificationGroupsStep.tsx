// Modifications step body: groups of students, each with one set of shared rules.
import { AccommodationLanguageSelect } from './AccommodationLanguageSelect';
import { StudentNameList } from '@/components/common/StudentNameList';
import React, {
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Trash2 } from 'lucide-react';
import { AuthContext } from '@/context/AuthContextValue';
import {
  SettingsRow,
  type SettingsRowControl,
} from '@/components/common/SettingsRow';
import { useQuizTranslationSettings } from '@/hooks/useQuizTranslationSettings';
import { QUIZ_TRANSLATION_LANGUAGES } from '@/config/quizTranslation';
import { QUIZ_READ_ALOUD_FEATURE } from '@/config/quizReadAloud';
import { SPEECH_TO_TEXT_FEATURE } from '@/utils/speechToText/types';
import { dictationLocaleFor } from '@/utils/speechToText/languages';
import { languageDisplayLabel } from '@/utils/languageDisplayLabel';
import { summarizeOverride } from '@/utils/studentOverrideSummary';
import {
  effectiveClassOverride,
  type ClassStudentRow,
} from '@/utils/studentTargetRef';
import {
  isNonEnglishQuizSource,
  uncoveredLocalesForTargets,
} from '@/utils/quizTranslationAdvisory';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { MODIFICATION_LEVELS_FEATURE } from '@/utils/quizModificationLevels';
import type { QuizSupport } from '@/types';
import type { ModificationsQuizContext } from './ModificationsView';
import type { ModificationClassGroup } from './ModificationsView.helpers';
import {
  StudentGroupPickMenu,
  type StudentGroupPickAnchors,
} from './StudentGroupPickMenu';
import { SupportsEditor } from './SupportsEditor';
import { QuestionsMenu } from './QuestionsMenu';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import {
  groupRuleLabels,
  hiddenOptionIdsForRule,
  isBlankGroup,
  levelChoiceOf,
  MODIFICATION_LEVEL_OPTIONS,
  newModificationGroup,
  withGroupStudents,
  type AnswerChoicesRule,
  type ModificationGroup,
  type ModificationLevelChoice,
  type TimeRule,
} from './modificationGroups';

import { AddLink } from '@/components/common/AddLink';
export interface ModificationGroupsStepProps {
  groups: ModificationGroup[];
  onChange: (next: ModificationGroup[]) => void;
  /** Targetable students the Classes step sends the quiz to. */
  rows: ClassStudentRow[];
  /** Saved class groups, offered above the students in the Students menu. */
  classGroups?: ModificationClassGroup[];
  /** Students in those classes with no school sign-in. */
  unresolvableCount: number;
  quizContext: ModificationsQuizContext;
  /** First time option's label ("15 min", "Standard"); absent hides the row. */
  timeLimitLabel?: string;
  /** Some question has a modified version; shows the Modified questions row. */
  hasModifiedQuestions?: boolean;
  /** Some question has a Level 2 version; the row offers Level 2. */
  hasLevel2Questions?: boolean;
  /** Current per-student overrides, for the translation advisory. */
  overridesByKey: Parameters<typeof effectiveClassOverride>[1];
  /** True while a support's Drive file is still being shared. */
  onSharingChange?: (sharing: boolean) => void;
  /** Shows the Printed version row. */
  printedAvailable?: boolean;
  /** Drive files of class presets: shared with the class, so never deleted here. */
  keepFileIds?: ReadonlySet<string>;
  /** Editing a launched quiz: the languages it serves, since nothing translates after assign. */
  servedLocales?: readonly string[];
}

export const ModificationRow = <T extends string = string>({
  label,
  emphasized = false,
  ...control
}: {
  label: string;
  /** Bold blue label for a setting that differs from the class. */
  emphasized?: boolean;
} & SettingsRowControl<T>): React.ReactElement => (
  <SettingsRow<T>
    {...(control as SettingsRowControl<T>)}
    label={
      <span className="inline-flex items-center gap-2">
        {emphasized && (
          <span
            className="h-2 w-2 shrink-0 rounded-full bg-brand-blue-primary"
            aria-hidden
          />
        )}
        {label}
      </span>
    }
    ariaLabel={label}
    className="flex min-h-11 flex-col justify-center py-1.5"
    labelClassName={`text-sm ${
      emphasized
        ? 'font-semibold text-brand-blue-dark'
        : 'font-medium text-slate-700'
    }`}
  />
);

const MODS_PICK_ANCHORS: StudentGroupPickAnchors = {
  button: tourAttr('assign-mods.students'),
  search: tourAttr('assign-mods.students-search'),
  student: (row) => tourFieldAttr('assign-mods.student', 'assign', row),
  group: (row) => tourFieldAttr('assign-mods.class-group', 'assign', row),
  clear: tourAttr('assign-mods.students-clear'),
  done: tourAttr('assign-mods.students-done'),
};

const TIME_RULES: Record<string, TimeRule> = {
  standard: 'standard',
  '1.5': 1.5,
  '2': 2,
  unlimited: 'unlimited',
};

// A launched quiz covers exactly the languages its session serves.
const servedCoverage = (locales: readonly string[]) => ({
  index: Object.fromEntries(
    locales.map((locale) => [
      locale,
      {
        driveFileId: '',
        reviewedCount: 1,
        staleCount: 0,
        questionCount: 1,
        sourceHashes: {},
        updatedAt: 0,
      },
    ])
  ),
});

export const ModificationGroupsStep: React.FC<ModificationGroupsStepProps> = ({
  groups,
  onChange,
  rows,
  classGroups = [],
  unresolvableCount,
  quizContext,
  timeLimitLabel,
  hasModifiedQuestions = false,
  hasLevel2Questions = false,
  overridesByKey,
  onSharingChange,
  printedAvailable = false,
  keepFileIds,
  servedLocales,
}) => {
  const { t } = useTranslation();
  const { driveService } = useGoogleDrive();
  const deleteDriveCopies = (supports: QuizSupport[] | undefined) => {
    for (const s of supports ?? [])
      if (s.kind === 'drive' && !keepFileIds?.has(s.fileId))
        void driveService?.deleteFile(s.fileId).catch(() => undefined);
  };
  const auth = useContext(AuthContext);
  const readAloudOn =
    auth?.canAccessFeature?.(QUIZ_READ_ALOUD_FEATURE) === true;
  const speechToTextOn =
    auth?.canAccessFeature?.(SPEECH_TO_TEXT_FEATURE) === true;
  const translationOn = auth?.canAccessFeature?.('quiz-translation') === true;
  const levelsOn =
    auth?.canAccessFeature?.(MODIFICATION_LEVELS_FEATURE) === true;
  const fewerQuestionsOn =
    quizContext.fewerQuestions === true && quizContext.questions.length > 1;
  // A subset saved before (per student, or from a class preset) stays visible so it can be cleared.
  const questionsRowFor = (g: ModificationGroup) =>
    fewerQuestionsOn ||
    (quizContext.questions.length > 0 && !!g.questionIds?.length);
  const { languages } = useQuizTranslationSettings(translationOn);
  const [openId, setOpenId] = useState<string | null>(null);

  const list = groups;
  const openGroup = list.find((g) => g.id === openId) ?? list[0];
  const rowByKey = useMemo(
    () => new Map(rows.map((r) => [r.key, r] as const)),
    [rows]
  );
  const namesOf = (g: ModificationGroup) =>
    g.studentKeys
      .map((k) => rowByKey.get(k)?.name)
      .filter((n): n is string => !!n);
  const answerChoicesUseful = !!hiddenOptionIdsForRule(
    quizContext.questions,
    'drop-one'
  );

  const set = (id: string, patch: Partial<ModificationGroup>) =>
    onChange(list.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  // A Drive share finishes after other edits, so supports apply to the latest groups.
  const latest = useRef(groups);
  useLayoutEffect(() => {
    latest.current = groups;
  });
  const updateSupports = (
    id: string,
    update: (prev: QuizSupport[]) => QuizSupport[]
  ) => {
    const current = latest.current;
    if (!current.some((g) => g.id === id)) {
      // The group was removed while its file was sharing.
      deleteDriveCopies(update([]));
      return;
    }
    const next = current.map((g) =>
      g.id === id ? { ...g, supports: update(g.supports ?? []) } : g
    );
    latest.current = next;
    onChange(next);
  };

  const translation = quizContext.translation;
  const advisory = useMemo(
    () =>
      translation
        ? uncoveredLocalesForTargets(
            rows.map((row) => ({
              name: row.name,
              language: effectiveClassOverride(row, overridesByKey)?.language,
            })),
            servedLocales ? servedCoverage(servedLocales) : translation
          )
        : [],
    [rows, overridesByKey, translation, servedLocales]
  );
  // Assign translates on its own, so the notice shows only when it can't.
  const autoTranslateBlocked =
    !!servedLocales ||
    isNonEnglishQuizSource(translation?.sourceLanguage) ||
    translation?.hasBankSlots === true ||
    (translation?.cap?.remaining ?? 1) <= 0;

  if (rows.length === 0) {
    return (
      <p className="text-sm text-slate-600">
        {t(
          'assignTargeting.noSignInStudents',
          'No one in the checked classes has a school sign-in, so there is nobody to modify individually.'
        )}
      </p>
    );
  }

  const languageOptions = QUIZ_TRANSLATION_LANGUAGES.filter(
    (l) =>
      languages.some((e) => e.code === l.code) || l.code === openGroup?.language
  );

  return (
    <div className="space-y-3">
      {(autoTranslateBlocked ? advisory : []).map((entry) => (
        <div
          key={entry.locale}
          role="status"
          className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
        >
          <span className="flex-1">
            {t('quizTranslation.assign.advisory.missing', {
              count: entry.names.length,
              others: entry.names.length - 1,
              name: entry.names[0],
              language: languageDisplayLabel(entry.locale),
            })}
          </span>
        </div>
      ))}
      {list.map((group, index) => {
        if (group.id !== openGroup?.id) {
          const names = namesOf(group);
          return (
            <button
              key={group.id}
              type="button"
              onClick={() => setOpenId(group.id)}
              {...tourFieldAttr(
                'assign-mods.group',
                'assign',
                `group-${index + 1}`
              )}
              className="flex w-full items-start justify-between gap-3 border-t border-slate-200 pt-2.5 text-left"
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-slate-800">
                  {names.length > 0 ? names.join('; ') : 'No students'}
                </span>
                <span className="block truncate text-xs text-slate-500">
                  {[
                    ...groupRuleLabels(group, languageDisplayLabel),
                    ...summarizeOverride(group.carried ?? {}, t).map(
                      (chip) => chip.charAt(0).toLowerCase() + chip.slice(1)
                    ),
                  ].join(', ') || 'No changes'}
                </span>
              </span>
              <span className="shrink-0 text-xs font-bold text-brand-blue-primary">
                Edit
              </span>
            </button>
          );
        }
        const listNames = group.studentKeys
          .map((k) => {
            const row = rowByKey.get(k);
            return row ? (row.listName ?? row.name) : undefined;
          })
          .filter((n): n is string => !!n);
        return (
          <div
            key={group.id}
            className={`divide-y divide-slate-100 ${list.length > 1 ? 'border-t border-slate-200 pt-1' : ''}`}
          >
            <div className="pb-2">
              <ModificationRow label="Students">
                <StudentGroupPickMenu
                  anchors={MODS_PICK_ANCHORS}
                  rows={rows}
                  classGroups={classGroups}
                  picked={group.studentKeys.filter((k) => rowByKey.has(k))}
                  onChange={(keys) =>
                    onChange(
                      withGroupStudents(list, group.id, [
                        ...group.studentKeys.filter((k) => !rowByKey.has(k)),
                        ...keys,
                      ])
                    )
                  }
                />
              </ModificationRow>
              <StudentNameList names={listNames} className="text-xs" />
              {unresolvableCount > 0 && (
                <p className="pt-1 text-xs text-slate-500">
                  {t(
                    'assignTargeting.noSignInCount',
                    '{{count}} students have no school sign-in and can’t be changed individually.',
                    { count: unresolvableCount }
                  )}
                </p>
              )}
            </div>
            {questionsRowFor(group) && (
              <ModificationRow label="Questions">
                <QuestionsMenu
                  questions={quizContext.questions}
                  picked={group.questionIds}
                  onChange={(questionIds) => set(group.id, { questionIds })}
                />
              </ModificationRow>
            )}
            {answerChoicesUseful && (
              <ModificationRow<AnswerChoicesRule>
                label="Answer choices"
                choice={{
                  value: group.answerChoices,
                  onChange: (answerChoices) => set(group.id, { answerChoices }),
                  anchor: tourAttr('assign-mods.answer-choices'),
                  options: [
                    { value: 'all', label: 'All' },
                    { value: 'drop-one', label: 'Remove 1 wrong' },
                    { value: 'two', label: '2 choices' },
                  ],
                }}
              />
            )}
            {timeLimitLabel && (
              <ModificationRow
                label="Time limit"
                choice={{
                  value: String(group.time),
                  onChange: (v) =>
                    set(group.id, { time: TIME_RULES[v] ?? 'standard' }),
                  anchor: tourAttr('assign-mods.time'),
                  options: [
                    { value: 'standard', label: timeLimitLabel },
                    { value: '1.5', label: '1.5x' },
                    { value: '2', label: '2x' },
                    { value: 'unlimited', label: 'None' },
                  ],
                }}
              />
            )}
            {hasModifiedQuestions &&
              (levelsOn &&
              (hasLevel2Questions || group.modificationLevel === 2) ? (
                <ModificationRow<ModificationLevelChoice>
                  label="Modified questions"
                  choice={{
                    value: levelChoiceOf(group),
                    onChange: (v) =>
                      set(group.id, {
                        modifiedQuestions: v !== 'off',
                        modificationLevel: v === '2' ? 2 : undefined,
                      }),
                    anchor: tourAttr('assign-mods.modification-level'),
                    options: MODIFICATION_LEVEL_OPTIONS,
                  }}
                />
              ) : (
                <ModificationRow
                  label="Modified questions"
                  toggle={{
                    checked: group.modifiedQuestions === true,
                    onChange: (modifiedQuestions) =>
                      set(group.id, {
                        modifiedQuestions,
                        modificationLevel: undefined,
                      }),
                    anchor: tourAttr('assign-mods.modified-questions'),
                  }}
                />
              ))}
            {readAloudOn && (
              <ModificationRow
                label="Read aloud"
                toggle={{
                  checked: group.readAloud,
                  onChange: (readAloud) => set(group.id, { readAloud }),
                  anchor: tourAttr('assign-mods.read-aloud'),
                }}
              />
            )}
            {speechToTextOn && (
              <ModificationRow
                label="Speech to text"
                toggle={{
                  checked: group.speechToText,
                  onChange: (speechToText) => set(group.id, { speechToText }),
                  anchor: tourAttr('assign-mods.speech-to-text'),
                }}
              />
            )}
            {speechToTextOn &&
              group.speechToText &&
              group.language &&
              !dictationLocaleFor(group.language) && (
                <p className="pb-1.5 text-xs text-slate-500">
                  Not available in {languageDisplayLabel(group.language)}. These
                  students will dictate in English.
                </p>
              )}
            {translationOn && languageOptions.length > 0 && (
              <ModificationRow label="Language">
                <AccommodationLanguageSelect
                  value={group.language}
                  onChange={(language) => set(group.id, { language })}
                  languages={languageOptions.map((l) => l.code)}
                  emptyLabel="Each student’s own"
                  anchor={tourAttr('assign-mods.language')}
                />
              </ModificationRow>
            )}
            {printedAvailable && (
              <ModificationRow
                label="Printed version"
                toggle={{
                  checked: group.printed === true,
                  onChange: (printed) => set(group.id, { printed }),
                  anchor: tourAttr('assign-mods.printed'),
                }}
              />
            )}
            <SupportsEditor
              supports={group.supports ?? []}
              onChange={(update) => updateSupports(group.id, update)}
              onSharingChange={onSharingChange}
              keepFileIds={keepFileIds}
            />
            {group.carried && (
              <p className="py-1.5 text-xs text-slate-500">
                {summarizeOverride(group.carried, t).join(', ')}
              </p>
            )}
            {(list.length > 1 || !isBlankGroup(group)) && (
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    deleteDriveCopies(group.supports);
                    const rest = list.filter((g) => g.id !== group.id);
                    onChange(rest.length > 0 ? rest : [newModificationGroup()]);
                    setOpenId(null);
                  }}
                  {...tourAttr('assign-mods.remove-group')}
                  className="touch-target-expand inline-flex items-center gap-1 text-xs font-bold text-brand-red-primary hover:underline"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  Remove group
                </button>
              </div>
            )}
          </div>
        );
      })}
      <AddLink
        onClick={() => {
          const added = newModificationGroup();
          onChange([...list, added]);
          setOpenId(added.id);
        }}
        anchor={tourAttr('assign-mods.add-group')}
        tone="brand"
        underline
        className="touch-target-expand text-left"
      >
        Another group with different changes
      </AddLink>
    </div>
  );
};
