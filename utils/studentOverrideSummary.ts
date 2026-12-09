/** Collapsed-row chip summary for a `StudentOverride` (M17 spec §5 B2, Decision 16). */

import { modificationLevelOf } from '@/utils/quizModificationLevels';
import type { TFunction } from 'i18next';
import type { StudentOverride } from '@/types';
import { languageDisplayLabel } from './languageDisplayLabel';

export const summarizeOverride = (
  override: StudentOverride,
  t: TFunction,
  opts: {
    totalQuestions?: number;
    subsetOf?: 'questions' | 'cards';
    /** Class defaults: 3 reads as one wrong answer removed, as in the assign step. */
    answerChoicesAsRule?: boolean;
  } = {}
): string[] => {
  const chips: string[] = [];
  if (override.timeMultiplier === 'unlimited')
    chips.push(
      t('studentOverride.chip.unlimitedTime', {
        defaultValue: 'Unlimited time',
      })
    );
  else if (override.timeMultiplier)
    chips.push(
      t('studentOverride.chip.extendedTime', {
        multiplier: override.timeMultiplier,
        defaultValue: '{{multiplier}}x time',
      })
    );
  if (override.questionIds) {
    const total = opts.totalQuestions ?? override.questionIds.length;
    chips.push(
      opts.subsetOf === 'cards'
        ? t('studentOverride.chip.cardSubset', {
            selected: override.questionIds.length,
            total,
            defaultValue: '{{selected}}/{{total}} cards',
          })
        : t('studentOverride.chip.questionSubset', {
            selected: override.questionIds.length,
            total,
            defaultValue: '{{selected}}/{{total}} Qs',
          })
    );
  }
  if (opts.answerChoicesAsRule && override.answerChoices === 3)
    chips.push(
      t('studentOverride.chip.oneWrongRemoved', {
        defaultValue: '1 wrong answer removed',
      })
    );
  else if (override.answerChoices)
    chips.push(
      t('studentOverride.chip.answerChoices', {
        count: override.answerChoices,
        defaultValue: '{{count}} answer choices',
      })
    );
  const hiddenCount = Object.values(
    override.hiddenOptionIdsByQuestion ?? {}
  ).reduce((sum, ids) => sum + ids.length, 0);
  if (hiddenCount > 0)
    chips.push(
      t('studentOverride.chip.hiddenOptions', {
        count: hiddenCount,
        defaultValue: '{{count}} option hidden',
        defaultValue_other: '{{count}} options hidden',
      })
    );
  const rubricCount = Object.keys(
    override.rubricOverrideByQuestion ?? {}
  ).length;
  if (rubricCount > 0)
    chips.push(
      t('studentOverride.chip.rubricSwaps', {
        count: rubricCount,
        defaultValue: '{{count}} rubric swap',
        defaultValue_other: '{{count}} rubric swaps',
      })
    );
  if (override.tabWarningThreshold === 'off')
    chips.push(
      t('studentOverride.chip.tabWarningsOff', {
        defaultValue: 'Tab warnings off',
      })
    );
  else if (typeof override.tabWarningThreshold === 'number')
    chips.push(
      t('studentOverride.chip.tabWarning', {
        threshold: override.tabWarningThreshold,
        defaultValue: 'Tab warning: {{threshold}}',
      })
    );
  if (override.tabAwayLimit === 'off')
    chips.push(
      t('studentOverride.chip.tabAwayOff', {
        defaultValue: 'No away auto-submit',
      })
    );
  else if (typeof override.tabAwayLimit === 'number')
    chips.push(
      t('studentOverride.chip.tabAway', {
        seconds: override.tabAwayLimit,
        defaultValue: 'Away limit: {{seconds}}s',
      })
    );
  if (override.blockCopyPaste === true)
    chips.push(
      t('studentOverride.chip.copyPastePrintBlocked', {
        defaultValue: 'No copy, paste or print',
      })
    );
  else if (override.blockCopyPaste === false)
    chips.push(
      t('studentOverride.chip.copyPastePrintAllowed', {
        defaultValue: 'Copy, paste and print allowed',
      })
    );
  if (modificationLevelOf(override) === 2)
    chips.push(
      t('studentOverride.chip.modificationLevel2', {
        defaultValue: 'Modified: Level 2',
      })
    );
  else if (override.modifiedQuestions)
    chips.push(
      t('studentOverride.chip.modifiedQuestions', {
        defaultValue: 'Modified questions',
      })
    );
  const supportCount = override.supports?.length ?? 0;
  if (supportCount > 0)
    chips.push(
      t('studentOverride.chip.supports', {
        count: supportCount,
        defaultValue: '{{count}} support',
        defaultValue_other: '{{count}} supports',
      })
    );
  if (override.readAloud)
    chips.push(
      t('studentOverride.chip.readAloud', { defaultValue: 'Read aloud' })
    );
  if (override.speechToText)
    chips.push(
      t('studentOverride.chip.speechToText', {
        defaultValue: 'Speech to text',
      })
    );
  if (override.skipSchoolProfile)
    chips.push(
      t('studentOverride.chip.anyBrowser', { defaultValue: 'Any browser' })
    );
  if (override.spellingHelp)
    chips.push(
      t('studentOverride.chip.spellingHelp', { defaultValue: 'Spelling help' })
    );
  if (override.language)
    chips.push(
      t('studentOverride.chip.language', {
        language: languageDisplayLabel(override.language),
        defaultValue: '{{language}}',
      })
    );
  if (override.openAt || override.closeAt)
    chips.push(
      t('studentOverride.chip.windowShifted', {
        defaultValue: 'Window shifted',
      })
    );
  return chips;
};
