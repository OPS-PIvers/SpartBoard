// Editor side of Flashcards Speak (docs/multilingual-pronunciation-engine.md F11, §4.3, S8): pure state helpers.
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

/** Unsaved IPA per card id, tied to the term it was typed for. */
export type SpeakIpaDrafts = Record<
  string,
  { term: string; ipa: SpeakIpaOverride }
>;

/** The card's draft IPA, unless its term changed since it was typed. */
export const ipaDraftFor = (
  card: FlashcardCard,
  drafts: SpeakIpaDrafts
): SpeakIpaOverride | undefined => {
  const draft = drafts[card.id];
  return draft && draft.term === card.term.trim() ? draft.ipa : undefined;
};

/** The set's own settings, else the district defaults for the language (F22). */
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

/** True when saved settings belong to this language (their dialects are its dialects). */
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

/** Changing one group row moves the preset to custom (§4.3). */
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

/** A Strict value the preset doesn't define also moves it to custom. */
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

/** The assign step's starting Speak rules: the teacher's last pick, else the set's, else the district's. */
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

/** The card's references were computed for its current term. */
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

/** The override to send for a card: the teacher's draft, else the saved one. */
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

/** The references were looked up for these accents; an accent that failed for a recorded reason counts. */
export const refsFitDialects = (
  speak: FlashcardCardSpeak,
  dialects: readonly SpeakDialect[]
): boolean =>
  speak.refs.every((ref) => dialects.includes(ref.dialect)) &&
  (Array.isArray(speak.dialects)
    ? dialects.every((d) => speak.dialects?.includes(d))
    : // Saved before lookups recorded their accents: a card with no refs can't say which it covered.
      speak.refs.length > 0 &&
      (dialects.every((d) =>
        speak.refs.some((ref) => ref.dialect === d && ref.source !== 'voice')
      ) ||
        // A language has at most two accents, so a recorded failure explains the missing one.
        (speak.reasons ?? []).some((r) => NO_REF_REASONS.includes(r))));

const SERVED_G2P_KEY = 'speakServedG2pVersion';
const SERVED_G2P_TTL_MS = 60 * 60 * 1000;
let servedG2pVersion: string | null = null;

// A stored version counts only for the client build and hour it was seen in, so an upgrade re-looks-up.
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

/** Remembers the engine version the lookup function reports, since it can trail this client's after a deploy. */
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

/** Test-only: forgets the served engine version, in memory and in storage. */
export const resetServedG2pVersion = () => {
  servedG2pVersion = null;
  try {
    localStorage.removeItem(SERVED_G2P_KEY);
  } catch {
    // Nothing stored to forget.
  }
};

/** The version is this client's engine or the one the function reports, with or without the voices-pending suffix. */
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

/** A card needs a lookup when its term, accents, IPA or the engine changed, or the last lookup failed. */
export function cardNeedsLookup(
  card: FlashcardCard,
  dialects: readonly SpeakDialect[],
  drafts: SpeakIpaDrafts
): boolean {
  const speak = speakForTerm(card);
  if (!speak || !Array.isArray(speak.refs)) return true;
  if (speak.reasons?.includes('lookup-failed')) return true;
  // A card waiting on voices is current; the background fill adds them.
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

/** Keeps the teacher's IPA so the retry on the next save still sends it. */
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

// Voice readings ride along with their accent's espeak reference, so they never change what the teacher confirmed.
const espeakRefs = (speak: FlashcardCardSpeak) =>
  speak.refs.filter((ref) => ref.source !== 'voice');

/** A teacher's confirmation survives a re-lookup that returns the same references. */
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

/** Needs-review cards the teacher hasn't confirmed yet. */
export const cardNeedsCheck = (card: FlashcardCard): boolean => {
  const speak = speakForTerm(card);
  return speak?.status === 'needs-review' && !speak.confirmedAt;
};

/** Mirrors the server's override cleanup, so the editor flags what the lookup would reject. */
export const ipaOverrideValid = (ipa: string): boolean =>
  ipa.trim() === '' ||
  tokenizeIpa(ipa.replace(/[/[\].]/g, '').replaceAll('ʏ', 'y')).ok;
