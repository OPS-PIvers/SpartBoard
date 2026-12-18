import type * as admin from '../firebaseAdmin';
import {
  computeSpeakReferences,
  FLASHCARDS_SPEAK_FEATURE_ID,
  parseLookupInput,
  SPEAK_G2P_VERSION,
  SPEAK_G2P_VOICES_PENDING,
} from '../pronunciation/lookup';
import { fitSpeakToDoc } from '../pronunciation/fitSpeakToDoc';
import type {
  FlashcardCardSpeak,
  SpeakDialect,
  SpeakLanguage,
} from '../pronunciation/types';
import { ToolError } from './activity';
import {
  setsPath,
  type FlashcardCard,
  type FlashcardSet,
} from './flashcardStore';
import {
  clampSpeakAttempts,
  normalizeSpeakAdminDefaults,
  ownSpeakFits,
  refsFitSpeakDialects,
  resolveSpeakSettings,
  SPEAK_DIALECTS,
  speakLanguageOf,
  speakPresetSettings,
  type SpeakAdminDefaults,
  type SpeakSettings,
  type SpeakSettingsInput,
} from './flashcardSpeakSettings';
import { safeErr } from '../safeLog';

type Firestore = admin.firestore.Firestore;
const ADMIN_DOC = 'admin_settings/flashcardsSpeak';

export async function readSpeakAdminDefaults(
  db: Firestore
): Promise<SpeakAdminDefaults> {
  try {
    return normalizeSpeakAdminDefaults((await db.doc(ADMIN_DOC).get()).data());
  } catch (err) {
    console.error('[mcpServer] Speak defaults read failed', {
      err: safeErr(err),
    });
    return normalizeSpeakAdminDefaults(undefined);
  }
}

export function applySpeakInput(
  language: SpeakLanguage,
  settings: SpeakSettings,
  input: SpeakSettingsInput
): SpeakSettings {
  const dialects = input.dialects
    ? SPEAK_DIALECTS[language].filter((d) => input.dialects?.includes(d))
    : settings.dialects;
  if (dialects.length === 0) {
    throw new ToolError(
      `Pick accents for this language: ${SPEAK_DIALECTS[language].join(', ')}.`
    );
  }
  return {
    ...settings,
    ...(input.level
      ? { preset: input.level, ...speakPresetSettings(language, input.level) }
      : {}),
    dialects,
    attempts:
      input.attempts === undefined
        ? settings.attempts
        : clampSpeakAttempts(input.attempts, settings.attempts),
    example: input.hear_it ?? settings.example,
  };
}

const espeakRefs = (speak: FlashcardCardSpeak) =>
  speak.refs.filter((ref) => ref.source !== 'voice');

export function cardSpeakCurrent(
  card: FlashcardCard,
  dialects: SpeakDialect[]
): boolean {
  const speak = card.speak as FlashcardCardSpeak | undefined;
  return (
    !!speak &&
    speak.term === card.term &&
    (speak.g2pVersion === SPEAK_G2P_VERSION ||
      speak.g2pVersion === SPEAK_G2P_VOICES_PENDING) &&
    Array.isArray(speak.refs) &&
    !speak.reasons?.includes('lookup-failed') &&
    refsFitSpeakDialects(speak, dialects)
  );
}

const lookupFailed = (card: FlashcardCard): FlashcardCardSpeak => ({
  term: card.term,
  refs: [],
  g2pVersion: SPEAK_G2P_VERSION,
  status: 'unavailable',
  reasons: ['lookup-failed'],
});

export async function attachSpeakReferences(
  cards: FlashcardCard[],
  language: SpeakLanguage,
  dialects: SpeakDialect[],
  compute: typeof computeSpeakReferences = computeSpeakReferences
): Promise<FlashcardCard[]> {
  const stale = cards.filter((card) => !cardSpeakCurrent(card, dialects));
  if (stale.length === 0) return cards;
  let found: Record<string, FlashcardCardSpeak>;
  try {
    const input = parseLookupInput({
      language,
      dialects,
      terms: stale.map((card) => {
        const previous = card.speak as FlashcardCardSpeak | undefined;
        const ipaOverride =
          previous?.term === card.term ? previous.ipaOverride : undefined;
        return {
          cardId: card.id,
          term: card.term,
          ...(ipaOverride ? { ipaOverride } : {}),
        };
      }),
    });
    found = (await compute(input, undefined, { voices: false })).cards;
  } catch (err) {
    console.error('[mcpServer] Speak lookup failed', { err: safeErr(err) });
    found = {};
  }
  const staleIds = new Set(stale.map((card) => card.id));
  return cards.map((card) =>
    staleIds.has(card.id)
      ? {
          ...card,
          speak: keepConfirmation(
            card.speak as FlashcardCardSpeak | undefined,
            found[card.id] ?? lookupFailed(card)
          ) as unknown as Record<string, unknown>,
        }
      : card
  );
}

const keepConfirmation = (
  previous: FlashcardCardSpeak | undefined,
  next: FlashcardCardSpeak
): FlashcardCardSpeak =>
  previous?.confirmedAt &&
  previous.term === next.term &&
  next.status === 'needs-review' &&
  JSON.stringify(espeakRefs(previous)) === JSON.stringify(espeakRefs(next))
    ? { ...next, confirmedAt: previous.confirmedAt }
    : next;

export interface SpeakCounts {
  ready: number;
  to_check: number;
  unavailable: number;
}

export const countSpeakCards = (cards: FlashcardCard[]): SpeakCounts => {
  const counts: SpeakCounts = { ready: 0, to_check: 0, unavailable: 0 };
  for (const card of cards) {
    const speak = card.speak as FlashcardCardSpeak | undefined;
    if (speak?.status === 'ready') counts.ready += 1;
    else if (speak?.status === 'needs-review' && !speak.confirmedAt) {
      counts.to_check += 1;
    } else if (speak?.status === 'needs-review') counts.ready += 1;
    else counts.unavailable += 1;
  }
  return counts;
};

export interface SpeakSaveResult {
  set: FlashcardSet;
  stamp?: SpeakSettings & { unclearConfidence: number };
  counts?: SpeakCounts;
}

export async function speakGranted(
  db: Firestore,
  email: string | null,
  uid: string
): Promise<boolean> {
  const { isGlobalFeatureGranted } = await import('../featureGrant');
  return isGlobalFeatureGranted(db, FLASHCARDS_SPEAK_FEATURE_ID, email, uid);
}

export async function prepareSpeakSave(
  db: Firestore,
  who: { email: string | null; uid: string },
  set: FlashcardSet,
  input: SpeakSettingsInput | undefined
): Promise<SpeakSaveResult> {
  const language = speakLanguageOf(set.termLanguage);
  if (input && !language) {
    throw new ToolError(
      'Speak works when the term language is Spanish, German or English.'
    );
  }
  const granted =
    language !== null && (await speakGranted(db, who.email, who.uid));
  if (input && !granted) {
    throw new ToolError('Speak is not turned on for this account.');
  }
  if (!language || !granted) {
    return { set: fitSpeakToDoc(`${setsPath(who.uid)}/${set.id}`, set) };
  }
  const own = ownSpeakFits(set.speak, language) ? set.speak : undefined;
  const defaults = await readSpeakAdminDefaults(db);
  const resolved = resolveSpeakSettings(language, own, defaults);
  const settings = input
    ? applySpeakInput(language, resolved, input)
    : resolved;
  const cards = await attachSpeakReferences(
    set.cards,
    language,
    settings.dialects
  );
  const next = fitSpeakToDoc(`${setsPath(who.uid)}/${set.id}`, {
    ...set,
    cards,
  });
  if (input || own) next.speak = settings as unknown as Record<string, unknown>;
  else delete next.speak;
  return {
    set: next,
    stamp: { ...settings, unclearConfidence: defaults.unclearConfidence },
    counts: countSpeakCards(next.cards),
  };
}
