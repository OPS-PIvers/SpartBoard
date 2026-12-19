export type SpeakLanguage = 'es' | 'de' | 'en';
export type SpeakDialect = 'es-419' | 'es-ES' | 'de-DE' | 'en-US';

export interface FlashcardSpeakReference {
  dialect: SpeakDialect;
  tokens: string[];
  stress: number[];
  letterSpans?: number[];
  source?: 'espeak' | 'voice';
  text?: string;
  wordEnds?: number[];
}

export type FlashcardSpeakStatus = 'ready' | 'needs-review' | 'unavailable';
export type FlashcardSpeakReason =
  | 'multi-word'
  | 'unrenderable'
  | 'untokenizable'
  | 'g2p-disagree'
  | 'stress-disagree'
  | 'language-switch'
  | 'lookup-failed'
  | 'set-too-large';

export interface FlashcardCardSpeak {
  term: string;
  refs: FlashcardSpeakReference[];
  g2pVersion: string;
  status: FlashcardSpeakStatus;
  reasons?: FlashcardSpeakReason[];
  dialects?: SpeakDialect[];
  confirmedAt?: number;
  ipaOverride?: Partial<Record<SpeakDialect, string>>;
}

export interface SpeakLookupTerm {
  cardId: string;
  term: string;
  ipaOverride?: Partial<Record<SpeakDialect, string>>;
}

export interface SpeakLookupInput {
  language: SpeakLanguage;
  dialects: SpeakDialect[];
  terms: SpeakLookupTerm[];
}

export interface SpeakLookupOutput {
  g2pVersion: string;
  cards: Record<string, FlashcardCardSpeak>;
}
