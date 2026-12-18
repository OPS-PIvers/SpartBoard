import { describe, it, expect } from 'vitest';
import en from '@/locales/en.json';
import de from '@/locales/de.json';
import es from '@/locales/es.json';
import fr from '@/locales/fr.json';

const REQUIRED_RANDOM_KEYS_NO_DEFAULT = [
  'sendToScoreboard',
  'scoreboardCreated',
  'scoreboardUpdated',
] as const;

const REQUIRED_RANDOM_TOP_KEYS = [
  'sendToScoreboard',
  'scoreboardCreated',
  'scoreboardUpdated',
  'shuffleHint',
  'groupSize',
  'expertLabelShort',
  'homeLabelShort',
  'launchJigsaw',
  'launchJigsawHint',
  'launchHomeGroup',
  'launchHomeGroupHint',
  'everyoneAbsentTitle',
  'updateAttendance',
  'stepperDecrease',
  'stepperIncrease',
  'modeChipAria',
  'modeChipAriaWithCount_one',
  'modeChipAriaWithCount_other',
  'modeChipTitle',
  'expertGroupCount',
  'homeGroupCount',
  'expertGroupCountReduced',
  'homeGroupCountReduced',
  'jigsawNeedsMultipleGroups',
  'restrictionsUnsatisfied',
] as const;

const REQUIRED_RANDOM_SUBSECTIONS = [
  'modes',
  'absent',
  'classContext',
] as const;

const REQUIRED_MODES_KEYS = ['single', 'shuffle', 'groups', 'jigsaw'] as const;

const REQUIRED_ABSENT_KEYS = [
  'title',
  'summary',
  'buttonLabel',
  'clearAll',
  'footer',
  'emptyRoster',
  'unnamedStudent',
  'ariaLabel',
] as const;

const REQUIRED_CLASS_CONTEXT_KEYS = [
  'triggerAria',
  'triggerAriaWithAbsent_one',
  'triggerAriaWithAbsent_other',
  'menuAria',
  'switchHeading',
  'markAbsentAction',
] as const;

describe('EN locale — widgets.random baseline', () => {
  it('has a widgets.random section', () => {
    expect(en).toHaveProperty(['widgets', 'random']);
  });

  it('has all required top-level keys (no-defaultValue group)', () => {
    for (const key of REQUIRED_RANDOM_KEYS_NO_DEFAULT) {
      expect(
        en.widgets.random,
        `en.widgets.random.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });

  it('has all required sub-sections', () => {
    for (const section of REQUIRED_RANDOM_SUBSECTIONS) {
      expect(
        en.widgets.random,
        `en.widgets.random.${section} is missing from EN`
      ).toHaveProperty(section);
    }
  });

  it('has all required widgets.random.modes keys', () => {
    for (const key of REQUIRED_MODES_KEYS) {
      expect(
        en.widgets.random.modes,
        `en.widgets.random.modes.${key} is missing from EN`
      ).toHaveProperty(key);
    }
  });
});

describe.each([
  { code: 'de', locale: de },
  { code: 'es', locale: es },
  { code: 'fr', locale: fr },
])('$code locale — widgets.random parity with EN', ({ code, locale }) => {
  it(`${code}: has a widgets.random section`, () => {
    expect(
      locale,
      `${code}.widgets.random section is entirely missing`
    ).toHaveProperty(['widgets', 'random']);
  });

  it(`${code}: has all required top-level keys (no-defaultValue group — loud bugs)`, () => {
    for (const key of REQUIRED_RANDOM_KEYS_NO_DEFAULT) {
      expect(
        locale,
        `${code}.widgets.random.${key} is missing — this is a LOUD bug (no defaultValue fallback)`
      ).toHaveProperty(['widgets', 'random', key]);
    }
  });

  it(`${code}: has all required top-level keys`, () => {
    for (const key of REQUIRED_RANDOM_TOP_KEYS) {
      expect(locale, `${code}.widgets.random.${key} is missing`).toHaveProperty(
        ['widgets', 'random', key]
      );
    }
  });

  it(`${code}: has all required sub-sections`, () => {
    for (const section of REQUIRED_RANDOM_SUBSECTIONS) {
      expect(
        locale,
        `${code}.widgets.random.${section} section is missing`
      ).toHaveProperty(['widgets', 'random', section]);
    }
  });

  it(`${code}: has all required widgets.random.modes keys`, () => {
    for (const key of REQUIRED_MODES_KEYS) {
      expect(
        locale,
        `${code}.widgets.random.modes.${key} is missing`
      ).toHaveProperty(['widgets', 'random', 'modes', key]);
    }
  });

  it(`${code}: has all required widgets.random.absent keys`, () => {
    for (const key of REQUIRED_ABSENT_KEYS) {
      expect(
        locale,
        `${code}.widgets.random.absent.${key} is missing`
      ).toHaveProperty(['widgets', 'random', 'absent', key]);
    }
  });

  it(`${code}: has all required widgets.random.classContext keys`, () => {
    for (const key of REQUIRED_CLASS_CONTEXT_KEYS) {
      expect(
        locale,
        `${code}.widgets.random.classContext.${key} is missing`
      ).toHaveProperty(['widgets', 'random', 'classContext', key]);
    }
  });
});
