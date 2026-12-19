import {
  filledIpaReadings,
  ipaValueOf,
  type SpeakIpaOverride,
} from '@/utils/pronunciation/ipaReadings';
import type {
  FlashcardCard,
  FlashcardCardSpeak,
  FlashcardSpeakReason,
  FlashcardSpeakSettings,
  FlashcardsSpeakAdminConfig,
  SpeakDialect,
  SpeakGroupSetting,
  SpeakLanguage,
  SpeakPreset,
} from '@/types';
import {
  SPEAK_DIALECTS,
  speakGroupIds,
  speakLanguageOf,
  speakPresetSettings,
} from '@/config/pronunciationGroups';
import { clampSpeakAttempts } from '@/config/flashcardsSpeakAdmin';
import { buildSpeakStamp } from '../utils/flashcardAssign';
import { tokenizeIpa } from '@/utils/pronunciation/tokenizeIpa';
import { SPEAK_G2P_VERSION } from '@/utils/pronunciation/g2pVersion';

export type SpeakIpaDrafts = Record<
  string,
  { term: string; ipa: SpeakIpaOverride }
>;

export const ipaDraftFor = (
  card: FlashcardCard,
  drafts: SpeakIpaDrafts
): SpeakIpaOverride | undefined => {
  const draft = drafts[card.id];
  return draft && draft.term === card.term.trim() ? draft.ipa : undefined;
};

export function initialSpeakSettings(
  termLanguage: string,
  own: FlashcardSpeakSettings | undefined,
  adminConfig: FlashcardsSpeakAdminConfig
): FlashcardSpeakSettings | null {
  const stamp = buildSpeakStamp(
    { termLanguage, speak: own },
    true,
    adminConfig,
    false
  );
  if (!stamp) return null;
  const {
    locked: _locked,
    unclearConfidence: _unclearConfidence,
    ...settings
  } = stamp;
  return settings;
}

export const settingsFitLanguage = (
  settings: FlashcardSpeakSettings | undefined,
  language: SpeakLanguage
): boolean =>
  !!settings &&
  settings.dialects.length > 0 &&
  settings.dialects.every((d) => SPEAK_DIALECTS[language].includes(d));

export function applySpeakPreset(
  settings: FlashcardSpeakSettings,
  language: SpeakLanguage,
  preset: SpeakPreset
): FlashcardSpeakSettings {
  if (preset === 'custom') return { ...settings, preset };
  return { ...settings, preset, ...speakPresetSettings(language, preset) };
}

export const setSpeakGroup = (
  settings: FlashcardSpeakSettings,
  groupId: string,
  value: SpeakGroupSetting
): FlashcardSpeakSettings =>
  settings.groups[groupId] === value
    ? settings
    : {
        ...settings,
        preset: 'custom',
        groups: { ...settings.groups, [groupId]: value },
      };

export const setSpeakStrict = (
  settings: FlashcardSpeakSettings,
  strict: boolean
): FlashcardSpeakSettings => {
  const presetStrict =
    settings.preset === 'custom' ? null : settings.preset === 'advanced';
  return {
    ...settings,
    strict,
    preset:
      presetStrict === null || presetStrict === strict
        ? settings.preset
        : 'custom',
  };
};

export function initialAssignSpeakSettings(
  termLanguage: string,
  own: FlashcardSpeakSettings | undefined,
  adminConfig: FlashcardsSpeakAdminConfig,
  last:
    | (Pick<
        FlashcardSpeakSettings,
        'preset' | 'strict' | 'attempts' | 'example'
      > &
        Partial<Pick<FlashcardSpeakSettings, 'groups'>>)
    | null
): FlashcardSpeakSettings | null {
  const base = initialSpeakSettings(
    termLanguage,
    last ? undefined : own,
    adminConfig
  );
  const language = speakLanguageOf(termLanguage);
  if (!base || !last || !language) return base;
  const ids = speakGroupIds(language);
  const customFits =
    last.preset === 'custom' &&
    !!last.groups &&
    Object.keys(last.groups).every((id) => ids.includes(id));
  const leveled = customFits
    ? { ...base, preset: 'custom' as const, groups: { ...last.groups } }
    : last.preset === 'custom'
      ? base
      : applySpeakPreset(base, language, last.preset);
  return {
    ...(customFits
      ? { ...leveled, strict: last.strict }
      : setSpeakStrict(leveled, last.strict)),
    attempts: clampSpeakAttempts(last.attempts, base.attempts),
    example: last.example,
  };
}

export const speakForTerm = (
  card: FlashcardCard
): FlashcardCardSpeak | undefined =>
  card.speak && card.speak.term === card.term ? card.speak : undefined;

const sameOverride = (
  a: SpeakIpaOverride | undefined,
  b: SpeakIpaOverride | undefined
): boolean => {
  const clean = (o: SpeakIpaOverride | undefined) =>
    Object.entries(o ?? {})
      .map(([k, v]) => [k, filledIpaReadings(v)] as const)
      .filter(([, v]) => v.length > 0)
      .sort(([x], [y]) => x.localeCompare(y));
  return JSON.stringify(clean(a)) === JSON.stringify(clean(b));
};

export function effectiveIpaOverride(
  card: FlashcardCard,
  drafts: SpeakIpaDrafts,
  dialects: readonly SpeakDialect[]
): SpeakIpaOverride | undefined {
  const source = ipaDraftFor(card, drafts) ?? speakForTerm(card)?.ipaOverride;
  const out: SpeakIpaOverride = {};
  for (const dialect of dialects) {
    const ipa = ipaValueOf(filledIpaReadings(source?.[dialect]));
    if (ipa !== undefined) out[dialect] = ipa;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

const NO_REF_REASONS: readonly FlashcardSpeakReason[] = [
  'unrenderable',
  'untokenizable',
  'multi-word',
];

export const refsFitDialects = (
  speak: FlashcardCardSpeak,
  dialects: readonly SpeakDialect[]
): boolean =>
  speak.refs.every((ref) => dialects.includes(ref.dialect)) &&
  (Array.isArray(speak.dialects)
    ? dialects.every((d) => speak.dialects?.includes(d))
    : speak.refs.length > 0 &&
      (dialects.every((d) =>
        speak.refs.some((ref) => ref.dialect === d && ref.source !== 'voice')
      ) ||
        (speak.reasons ?? []).some((r) => NO_REF_REASONS.includes(r))));

const SERVED_G2P_KEY = 'speakServedG2pVersion';
const SERVED_G2P_TTL_MS = 60 * 60 * 1000;
let servedG2pVersion: string | null = null;

const servedVersion = (): string => {
  if (servedG2pVersion === null) {
    servedG2pVersion = '';
    try {
      const raw = localStorage.getItem(SERVED_G2P_KEY);
      const saved = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
      if (
        saved &&
        typeof saved.version === 'string' &&
        saved.client === SPEAK_G2P_VERSION &&
        typeof saved.at === 'number' &&
        Date.now() - saved.at < SERVED_G2P_TTL_MS
      )
        servedG2pVersion = saved.version;
    } catch {
      // Unreadable storage counts as nothing stored.
    }
  }
  return servedG2pVersion;
};

export const noteServedG2pVersion = (version: string) => {
  if (!version) return;
  servedG2pVersion = version;
  try {
    if (version === SPEAK_G2P_VERSION) localStorage.removeItem(SERVED_G2P_KEY);
    else
      localStorage.setItem(
        SERVED_G2P_KEY,
        JSON.stringify({
          version,
          client: SPEAK_G2P_VERSION,
          at: Date.now(),
        })
      );
  } catch {
    // Storage can be blocked; the version still holds for this page.
  }
};

export const resetServedG2pVersion = () => {
  servedG2pVersion = null;
  try {
    localStorage.removeItem(SERVED_G2P_KEY);
  } catch {
    // Nothing stored to forget.
  }
};

export const speakVersionMatches = (
  version: string,
  pending: boolean
): boolean => {
  const suffix = pending ? '/pending' : '';
  return (
    version === `${SPEAK_G2P_VERSION}${suffix}` ||
    (!!servedVersion() && version === `${servedVersion()}${suffix}`)
  );
};

export function cardNeedsLookup(
  card: FlashcardCard,
  dialects: readonly SpeakDialect[],
  drafts: SpeakIpaDrafts
): boolean {
  const speak = speakForTerm(card);
  if (!speak || !Array.isArray(speak.refs)) return true;
  if (speak.reasons?.includes('lookup-failed')) return true;
  if (
    !speakVersionMatches(speak.g2pVersion, false) &&
    !(
      speakVersionMatches(speak.g2pVersion, true) &&
      Array.isArray(speak.dialects)
    )
  )
    return true;
  if (!refsFitDialects(speak, dialects)) return true;
  if (speak.refs.length === 0 && speak.status !== 'unavailable') return true;
  return !sameOverride(
    effectiveIpaOverride(card, drafts, dialects),
    speak.ipaOverride
  );
}

export const lookupFailedSpeak = (
  card: FlashcardCard,
  g2pVersion = '',
  ipaOverride?: SpeakIpaOverride
): FlashcardCardSpeak => ({
  term: card.term,
  refs: [],
  g2pVersion,
  status: 'unavailable',
  reasons: ['lookup-failed'],
  ...(ipaOverride ? { ipaOverride } : {}),
});

const espeakRefs = (speak: FlashcardCardSpeak) =>
  speak.refs.filter((ref) => ref.source !== 'voice');

export const keepSpeakConfirmation = (
  previous: FlashcardCardSpeak | undefined,
  next: FlashcardCardSpeak
): FlashcardCardSpeak =>
  previous?.confirmedAt &&
  previous.term === next.term &&
  next.status === 'needs-review' &&
  JSON.stringify(espeakRefs(previous)) === JSON.stringify(espeakRefs(next))
    ? { ...next, confirmedAt: previous.confirmedAt }
    : next;

export const cardNeedsCheck = (card: FlashcardCard): boolean => {
  const speak = speakForTerm(card);
  return speak?.status === 'needs-review' && !speak.confirmedAt;
};

export const ipaOverrideValid = (ipa: string): boolean =>
  ipa.trim() === '' ||
  tokenizeIpa(ipa.replace(/[/[\].]/g, '').replaceAll('ʏ', 'y')).ok;
