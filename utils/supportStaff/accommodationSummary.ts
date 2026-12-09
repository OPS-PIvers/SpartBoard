// The accommodations set for one student, as label and value rows, worded like the editor's own rows.
import { modificationLevelOf } from '@/utils/quizModificationLevels';
import type { StudentOverride } from '@/types';
import { languageDisplayLabel } from '@/utils/languageDisplayLabel';

export type AccommodationSection = 'Questions' | 'Time' | 'Help' | 'Focus';

export interface SetAccommodation {
  key: string;
  section: AccommodationSection;
  label: string;
  value: string;
}

const after = (n: number | 'off', unit: string) =>
  n === 'off' ? 'Never' : `After ${n} ${unit}`;

/** Only the settings that differ from the class, in the editor's order. */
export function setAccommodations(
  o: StudentOverride,
  startHold = false
): SetAccommodation[] {
  const rows: SetAccommodation[] = [];
  const add = (
    key: string,
    section: AccommodationSection,
    label: string,
    value: string
  ) => rows.push({ key, section, label, value });
  if (o.answerChoices === 3)
    add('answers', 'Questions', 'Answer choices', 'Remove 1 wrong');
  else if (o.answerChoices === 2)
    add('answers', 'Questions', 'Answer choices', '2 choices');
  if (o.modifiedQuestions === true)
    add(
      'modified',
      'Questions',
      'Modified questions',
      modificationLevelOf(o) === 2 ? 'Level 2' : 'On'
    );
  if (o.timeMultiplier !== undefined)
    add(
      'time',
      'Time',
      'Time limit',
      o.timeMultiplier === 'unlimited' ? 'None' : `${o.timeMultiplier}x`
    );
  if (o.readAloud === true) add('read', 'Help', 'Read aloud', 'On');
  if (o.speechToText === true) add('stt', 'Help', 'Speech to text', 'On');
  if (o.language)
    add('lang', 'Help', 'Language', languageDisplayLabel(o.language));
  const supports = o.supports ?? [];
  if (supports.length > 0)
    add(
      'supports',
      'Help',
      'Supports',
      supports.map((s) => s.title).join('; ')
    );
  if (o.blockCopyPaste !== undefined)
    add(
      'copy',
      'Focus',
      'Copy, paste and print',
      o.blockCopyPaste ? 'Block' : 'Allow'
    );
  if (o.skipSchoolProfile === true)
    add('browser', 'Focus', 'Allow any browser', 'On');
  if (o.tabWarningThreshold !== undefined)
    add(
      'tabs',
      'Focus',
      'Auto-submit after tab switches',
      after(o.tabWarningThreshold, 'switches')
    );
  if (o.tabAwayLimit !== undefined)
    add(
      'away',
      'Focus',
      'Auto-submit if away too long',
      after(o.tabAwayLimit, 'sec')
    );
  if (startHold) add('hold', 'Focus', 'Takes tests with Support staff', 'On');
  return rows;
}

/** A closed step's one-line value: the set labels, or that nothing differs from the class. */
export const sectionValue = (
  rows: SetAccommodation[],
  section: AccommodationSection
): string => {
  const set = rows.filter((r) => r.section === section);
  return set.length === 0
    ? 'Same as class'
    : set.map((r) => `${r.label}: ${r.value}`).join(' · ');
};
