import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

const REQUIRED_GROUPS_KEYS = [
  'studentsTab',
  'groupsTab',
  'newGroupName',
  'emptyGroupsTitle',
  'emptyGroupsSubtitle',
  'addGroup',
  'editGroupMembers',
  'removeGroup',
  'groupMemberCount_one',
  'groupMemberCount_other',
  'noStudentsToGroup',
  'splitClass',
  'splitCountLabel',
  'splitNameLabel',
  'splitConfirm',
  'splitNamePrefix',
  'bellPeriod',
  'bellPeriodNone',
] as const;

type LocaleFile = typeof en;

describe('EN locale — sidebar.classes group-editor keys baseline', () => {
  it('has all required sidebar.classes group-editor keys', () => {
    for (const key of REQUIRED_GROUPS_KEYS) {
      expect(
        en.sidebar.classes,
        `en.sidebar.classes.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });
});

describe.each([
  { code: 'de', locale: de as unknown as LocaleFile },
  { code: 'es', locale: es as unknown as LocaleFile },
  { code: 'fr', locale: fr as unknown as LocaleFile },
])(
  '$code locale — sidebar.classes group-editor key parity with EN',
  ({ code, locale }) => {
    it(`${code}: has all required sidebar.classes group-editor keys`, () => {
      const classes = (locale.sidebar as Record<string, unknown>).classes as
        Record<string, unknown> | undefined;
      for (const key of REQUIRED_GROUPS_KEYS) {
        expect(
          classes,
          `${code}.sidebar.classes.${key} is missing`
        ).toHaveProperty(key);
      }
    });
  }
);
