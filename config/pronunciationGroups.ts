import type {
  FlashcardSpeakSettings,
  SpeakDialect,
  SpeakGroupSetting,
  SpeakLanguage,
  SpeakPreset,
} from '@/types';

export interface PronunciationPair {
  target: string;
  spoken: string;
  final?: true;
}

export interface PronunciationGroup {
  id: string;
  pairs: readonly PronunciationPair[];
}

export const SPEAK_LANGUAGES: readonly SpeakLanguage[] = ['es', 'de', 'en'];

export const SPEAK_DIALECTS: Readonly<
  Record<SpeakLanguage, readonly SpeakDialect[]>
> = {
  es: ['es-419', 'es-ES'],
  de: ['de-DE'],
  en: ['en-US'],
};

export const DEFAULT_SPEAK_DIALECTS: Readonly<
  Record<SpeakLanguage, readonly SpeakDialect[]>
> = SPEAK_DIALECTS;

export const STRESS_GROUP_ID = 'stress';

const pairs = (...list: Array<[string, string]>): PronunciationPair[] =>
  list.map(([target, spoken]) => ({ target, spoken }));

const finalPairs = (...list: Array<[string, string]>): PronunciationPair[] =>
  list.map(([target, spoken]) => ({ target, spoken, final: true }));

const withReverse = (...list: Array<[string, string]>): PronunciationPair[] =>
  pairs(...list, ...list.map(([a, b]): [string, string] => [b, a]));

const stressGroup: PronunciationGroup = { id: STRESS_GROUP_ID, pairs: [] };

export const PRONUNCIATION_GROUPS: Readonly<
  Record<SpeakLanguage, readonly PronunciationGroup[]>
> = {
  es: [
    { id: 'es-trill', pairs: pairs(['r', 'ɾ'], ['r', 'ɹ']) },
    { id: 'es-tap', pairs: pairs(['ɾ', 'ɹ'], ['ɾ', 'd']) },
    {
      id: 'es-soft-bdg',
      pairs: withReverse(['β', 'b'], ['ð', 'd'], ['ɣ', 'ɡ']),
    },
    {
      id: 'es-aspiration',
      pairs: pairs(['p', 'pʰ'], ['t', 'tʰ'], ['k', 'kʰ']),
    },
    { id: 'es-vowel-glide', pairs: pairs(['e', 'eɪ'], ['o', 'oʊ']) },
    {
      id: 'es-vowel-reduce',
      pairs: pairs(['a', 'ə'], ['e', 'ə'], ['o', 'ə']),
    },
    { id: 'es-jota', pairs: pairs(['x', 'h']) },
    stressGroup,
  ],
  de: [
    { id: 'de-r', pairs: pairs(['r', 'ɹ'], ['ɾ', 'ɹ']) },
    {
      id: 'de-ich-ach',
      pairs: pairs(['ç', 'ʃ'], ['ç', 'x'], ['x', 'k'], ['x', 'h']),
    },
    {
      id: 'de-umlaut',
      pairs: pairs(
        ['yː', 'uː'],
        ['yː', 'iː'],
        ['øː', 'oː'],
        ['øː', 'eː'],
        ['œ', 'ɔ'],
        ['œ', 'ɛ']
      ),
    },
    {
      id: 'de-vowel-length',
      pairs: withReverse(
        ['ɑː', 'a'],
        ['eː', 'ɛ'],
        ['iː', 'ɪ'],
        ['oː', 'ɔ'],
        ['uː', 'ʊ']
      ),
    },
    { id: 'de-final', pairs: finalPairs(['t', 'd'], ['p', 'b'], ['k', 'ɡ']) },
    {
      id: 'de-endings',
      pairs: pairs(['ɜ', 'ɜː'], ['ɜ', 'ɚ'], ['ə', 'ɛ'], ['ə', 'e']),
    },
    stressGroup,
  ],
  en: [
    {
      id: 'en-th',
      pairs: pairs(['θ', 't'], ['θ', 'f'], ['θ', 's'], ['ð', 'd'], ['ð', 'z']),
    },
    { id: 'en-r', pairs: pairs(['ɹ', 'ɾ'], ['ɹ', 'r'], ['ɹ', 'ʁ']) },
    {
      id: 'en-vowel-length',
      pairs: pairs(['iː', 'ɪ'], ['ɪ', 'iː'], ['uː', 'ʊ'], ['ʊ', 'uː']),
    },
    { id: 'en-reduced', pairs: pairs(['ə', 'ʌ'], ['ə', 'ɐ'], ['ɚ', 'ɜː']) },
    {
      id: 'en-final-voicing',
      pairs: finalPairs(['z', 's'], ['d', 't'], ['v', 'f']),
    },
    stressGroup,
  ],
};

export const RECOGNIZER_TOLERANCE: Readonly<
  Record<SpeakLanguage, readonly PronunciationPair[]>
> = {
  es: [
    ...pairs(['ɾ', 'r']),
    ...withReverse(['ʝ', 'j'], ['j', 'ʎ'], ['ʝ', 'ʎ']),
  ],
  de: [],
  en: [],
};

export type SpeakPresetId = Exclude<SpeakPreset, 'custom'>;

export const SPEAK_PRESET_IDS: readonly SpeakPresetId[] = [
  'beginner',
  'intermediate',
  'advanced',
];

const PRESET_FORGIVE: Readonly<
  Record<Exclude<SpeakPresetId, 'advanced'>, ReadonlySet<string>>
> = {
  beginner: new Set([
    'es-trill',
    'es-tap',
    'es-aspiration',
    'es-soft-bdg',
    'es-jota',
    'de-r',
    'de-ich-ach',
    'de-final',
    'de-endings',
    'en-r',
    'en-th',
    'en-final-voicing',
    'en-reduced',
    STRESS_GROUP_ID,
  ]),
  intermediate: new Set([
    'es-aspiration',
    'es-soft-bdg',
    'de-endings',
    'en-final-voicing',
    'en-reduced',
    STRESS_GROUP_ID,
  ]),
};

export const presetForgiveIds = (
  preset: Exclude<SpeakPresetId, 'advanced'>
): ReadonlySet<string> => PRESET_FORGIVE[preset];

export function speakPresetSettings(
  language: SpeakLanguage,
  preset: SpeakPresetId
): Pick<FlashcardSpeakSettings, 'strict' | 'groups'> {
  const groups: Record<string, SpeakGroupSetting> = {};
  for (const group of PRONUNCIATION_GROUPS[language]) {
    groups[group.id] =
      preset === 'advanced'
        ? 'follow'
        : PRESET_FORGIVE[preset].has(group.id)
          ? 'forgive'
          : 'require';
  }
  return { strict: preset === 'advanced', groups };
}

export const speakGroupIds = (language: SpeakLanguage): string[] =>
  PRONUNCIATION_GROUPS[language].map((group) => group.id);

export const isSpeakLanguage = (value: string): value is SpeakLanguage =>
  (SPEAK_LANGUAGES as readonly string[]).includes(value);

export function speakLanguageOf(
  termLanguage: string | null | undefined
): SpeakLanguage | null {
  const primary = (termLanguage ?? '').trim().split(/[-_]/)[0].toLowerCase();
  return isSpeakLanguage(primary) ? primary : null;
}
