import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AArrowDown,
  AArrowUp,
  ArrowLeft,
  CircleX,
  FileCheck2,
  Layers3,
  Mic,
  PenLine,
  RotateCcw,
  Settings,
  X,
} from 'lucide-react';
import type {
  FlashcardAnswerLogEntry,
  FlashcardCard,
  FlashcardCheckWriteEntry,
  FlashcardFlag,
  FlashcardMode,
  FlashcardModeSettings,
  FlashcardStudySettings,
  FlashcardSpeakStudentSettings,
  FlashcardStudyState,
  FlashcardTestType,
} from '@/types';
import {
  DEFAULT_FLASHCARD_MASTERY_THRESHOLD,
  buildFlashcardRoundQueue,
  buildMissedRoundCards,
  buildSpeakRoundQueue,
  countMasteredFlashcards,
  isFlashcardMastered,
  isSpeakableCard,
  missedFlashcards,
  type FlashcardSpeakTally,
} from '@/utils/flashcardSchedule';
import { speakLanguageOf } from '@/config/pronunciationGroups';
import {
  applySpeakWordFixes,
  type SpeakWordFixes,
} from '@/utils/pronunciation/wordFixes';
import {
  SPEAK_ATTEMPTS_MAX,
  SPEAK_ATTEMPTS_MIN,
  clampSpeakAttempts,
} from '@/config/flashcardsSpeakAdmin';
import type { FlashcardProgressAdapter } from './adapters';
import type { SpeakModeProps } from './SpeakMode';
import { FlashcardsMode } from './FlashcardsMode';
import { WriteMode } from './WriteMode';
import { TestMode } from './TestMode';
import { CheckSubmitPanel } from './PlayerPrimitives';
import { cx, DEFINITION_MODES, isTermOnlyDeck } from './playerUtils';
import {
  tourAttr,
  tourFieldAttr,
  type TourAnchorAttrs,
} from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';

// Lazy so the player's first render never loads the recognizer (plan §7 performance).
const SpeakMode = lazy(() =>
  import('./SpeakMode').then((module) => ({ default: module.SpeakMode }))
);

const DEFAULT_SETTINGS: FlashcardModeSettings = {
  showFirst: 'term',
  shuffle: false,
  favoritesOnly: false,
  hideMastered: false,
  strict: false,
  testTypes: ['mc', 'fib'],
  testCount: 'all',
};

interface PlayerSession {
  study: FlashcardStudyState;
  round: number;
  roundCards: FlashcardCard[];
  speakRound: number;
  speakCards: FlashcardCard[];
}

/** The teacher's Speak stamp (F21); present means Speak is offered. */
export type FlashcardPlayerSpeak = FlashcardSpeakStudentSettings & {
  locked?: boolean;
};

interface SpeakPrefs {
  attempts?: number;
  example?: boolean;
  autoContinue?: boolean;
}

export interface FlashcardCheckSubmission {
  answerLog: FlashcardAnswerLogEntry[];
  flags: FlashcardFlag[];
}

/** Check assignments: one locked mode, then a single server-graded submission. */
export interface FlashcardPlayerCheck {
  mode: FlashcardMode;
  masteryThreshold?: number;
  initialCheckLog?: Record<string, FlashcardCheckWriteEntry>;
  /** Test multiple choice shows this many answers instead of 4 (an accommodation). */
  answerChoices?: number;
  submitting: boolean;
  error?: string | null;
  onCheckWrite?: (cardId: string, entry: FlashcardCheckWriteEntry) => void;
  onSubmit: (submission: FlashcardCheckSubmission) => void;
}

const checkWriteEntry = (
  current: FlashcardCheckWriteEntry | undefined,
  update: Partial<FlashcardCheckWriteEntry>
): FlashcardCheckWriteEntry => {
  const entry: FlashcardCheckWriteEntry = {
    response: update.response ?? current?.response ?? '',
    attempts: update.attempts ?? current?.attempts ?? 0,
    done: update.done ?? current?.done ?? false,
  };
  if (update.flagged ?? current?.flagged) entry.flagged = true;
  return entry;
};

export interface FlashcardPlayerProps {
  cards: FlashcardCard[];
  termLanguage: string;
  definitionLanguage: string;
  adapter: FlashcardProgressAdapter;
  initialSettings?: Partial<FlashcardModeSettings>;
  /** Teacher-locked settings; only Shuffle stays editable, in Flashcards mode. */
  lockedSettings?: FlashcardModeSettings;
  /** Study resource: the teacher's starting settings, which students can't change while locked. */
  studySettings?: FlashcardStudySettings;
  check?: FlashcardPlayerCheck;
  allowedModes?: FlashcardMode[];
  speak?: FlashcardPlayerSpeak;
  /** District word fixes (utils/pronunciation/wordFixes.ts), applied to Speak only. */
  speakFixes?: SpeakWordFixes;
  /** Admin Say it only: offers to save what the recognizer heard as an accepted reading. */
  onSaveHeard?: SpeakModeProps['onSaveHeard'];
  /** The page runs inside a frame, which may block the microphone (F12). */
  framed?: boolean;
  theme?: 'light' | 'present';
  seed?: string;
  /** Test shows one question at a time under a question bar (assigned sessions). */
  testQuestionBar?: boolean;
  /** Students can study just the cards they missed (stamped on study assignments). */
  missedCards?: boolean;
  onSettingsChange?: (settings: FlashcardModeSettings) => void;
  /** Present mode text size step the board saved; 1 is the fitted size. */
  textZoom?: number;
  onTextZoomChange?: (zoom: number) => void;
  onBack?: () => void;
}

const TEXT_ZOOM_STEPS = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.15, 1.3, 1.5, 1.75, 2];

const textZoomButtonClass =
  'touch-target-expand rounded-full bg-white/10 text-white transition hover:bg-white/20 disabled:opacity-40 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-rose-300';

const nearestZoomStep = (zoom: number): number =>
  TEXT_ZOOM_STEPS.reduce(
    (best, step, index) =>
      Math.abs(step - zoom) < Math.abs(TEXT_ZOOM_STEPS[best] - zoom)
        ? index
        : best,
    0
  );

const modes: Array<{
  id: FlashcardMode;
  labelKey: string;
  icon: React.ComponentType<{ style?: React.CSSProperties }>;
}> = [
  { id: 'flashcards', labelKey: 'flashcards.modes.flashcards', icon: Layers3 },
  { id: 'write', labelKey: 'flashcards.modes.write', icon: PenLine },
  { id: 'test', labelKey: 'flashcards.modes.test', icon: FileCheck2 },
  { id: 'speak', labelKey: 'flashcards.modes.speak', icon: Mic },
];

// A district word fix changes a card's Speak status or readings, so it rebuilds the queues too.
const deckEntrySignature = (card: FlashcardCard): string =>
  `${card.id}:${card.term}:${card.definition}:${card.speak?.status ?? ''}:${card.speak?.refs.map((ref) => ref.tokens.join(' ')).join('|') ?? ''}`;

export const FlashcardPlayer: React.FC<FlashcardPlayerProps> = ({
  cards: deckCards,
  termLanguage,
  definitionLanguage,
  adapter,
  initialSettings,
  lockedSettings,
  studySettings,
  check,
  allowedModes: requestedModes = ['flashcards', 'write', 'test', 'speak'],
  speak,
  speakFixes,
  onSaveHeard,
  framed = false,
  theme = 'light',
  seed = 'flashcards',
  testQuestionBar,
  missedCards = false,
  onSettingsChange,
  textZoom: savedTextZoom = 1,
  onTextZoomChange,
  onBack,
}) => {
  const { t } = useTranslation();
  const dark = theme === 'present';
  const locked = Boolean(lockedSettings);
  const studyLocked = !check && studySettings?.locked === true;
  const speakCheck = check?.mode === 'speak';
  const speakLanguage =
    speak && (check ? speakCheck : requestedModes.includes('speak'))
      ? speakLanguageOf(termLanguage)
      : null;
  const cards = useMemo(
    () =>
      speakLanguage && speakFixes
        ? applySpeakWordFixes(deckCards, speakLanguage, speakFixes)
        : deckCards,
    [deckCards, speakFixes, speakLanguage]
  );
  // Without a stamp and a supported language there is no Speak tab and no Speak state (F21).
  const termOnly = isTermOnlyDeck(deckCards);
  const allowedModes = check
    ? [check.mode]
    : requestedModes.filter(
        (id) =>
          (id !== 'speak' || speakLanguage !== null) &&
          !(termOnly && DEFINITION_MODES.includes(id))
      );
  const masteryThreshold =
    check?.masteryThreshold ?? DEFAULT_FLASHCARD_MASTERY_THRESHOLD;
  const [settings, setSettings] = useState<FlashcardModeSettings>(() => {
    const studyStart = studySettings
      ? {
          showFirst: studySettings.showFirst,
          shuffle: studySettings.shuffle,
          strict: studySettings.strict,
          testTypes: studySettings.testTypes,
        }
      : {};
    const base = {
      ...DEFAULT_SETTINGS,
      ...initialSettings,
      ...(check ? {} : studyStart),
      ...lockedSettings,
    };
    return {
      ...base,
      testTypes:
        base.testTypes.length > 0 ? base.testTypes : DEFAULT_SETTINGS.testTypes,
      ...(check ? { favoritesOnly: false } : {}),
      ...(check?.mode === 'flashcards' ? { hideMastered: true } : {}),
    };
  });
  const [chosenMode, setMode] = useState<FlashcardMode>(
    allowedModes[0] ?? 'flashcards'
  );
  // Speak drops out if the stamp goes away mid-session; fall back to the first mode left.
  const mode = allowedModes.includes(chosenMode)
    ? chosenMode
    : (allowedModes[0] ?? 'flashcards');
  const [zoomStep, setZoomStep] = useState(() =>
    nearestZoomStep(savedTextZoom)
  );
  const changeTextZoom = (delta: -1 | 1): void => {
    const next = Math.min(
      TEXT_ZOOM_STEPS.length - 1,
      Math.max(0, zoomStep + delta)
    );
    setZoomStep(next);
    onTextZoomChange?.(TEXT_ZOOM_STEPS[next]);
  };
  const showTextZoom = dark && mode === 'flashcards' && !check;
  const [checkLog, setCheckLog] = useState<
    Record<string, FlashcardCheckWriteEntry>
  >(() => check?.initialCheckLog ?? {});
  // A Speak check asks each undecided card once, in deck order; its round summary leads to Submit.
  // Ids are frozen so word fixes that load later still apply; the server grades every card speakable as saved.
  const [speakCheckIds] = useState<string[]>(() =>
    speakCheck
      ? deckCards
          .filter(
            (card) =>
              isSpeakableCard(card) && !check?.initialCheckLog?.[card.id]?.done
          )
          .map((card) => card.id)
      : []
  );
  const speakCheckCards = useMemo(() => {
    if (speakCheckIds.length === 0) return [];
    const fixed = new Map(cards.map((card) => [card.id, card]));
    const raw = new Map(deckCards.map((card) => [card.id, card]));
    return speakCheckIds.flatMap((id) => {
      const withFix = fixed.get(id);
      if (withFix && isSpeakableCard(withFix)) return [withFix];
      const original = raw.get(id);
      return original ? [original] : [];
    });
  }, [speakCheckIds, cards, deckCards]);
  const [speakCheckFinished, setSpeakCheckFinished] = useState(
    () => speakCheck && speakCheckIds.length === 0
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Check rounds and Present mode never offer the missed pile.
  const missedEnabled = missedCards && adapter.showsMarks && !check;
  const [missedOnly, setMissedOnly] = useState(false);
  const [testDraft, setTestDraft] = useState<{
    key: string;
    answers: Record<string, { type: string; response: string }>;
  }>({ key: '', answers: {} });
  const [speakPrefs, setSpeakPrefs] = useState<SpeakPrefs>({});
  const [deckSignature, setDeckSignature] = useState(() =>
    cards.map(deckEntrySignature).join('\u0000')
  );
  const speakQueueFor = (
    study: FlashcardStudyState,
    nextSettings: FlashcardModeSettings,
    fromRound: number
  ): { round: number; cards: FlashcardCard[] } =>
    speakLanguage
      ? buildSpeakRoundQueue({
          cards,
          speak: study.speak,
          speakRound: fromRound,
          starred: study.starred,
          favoritesOnly: nextSettings.favoritesOnly,
          hideMastered: nextSettings.hideMastered,
          masteryThreshold,
          shuffle: nextSettings.shuffle,
          seed,
        })
      : { round: fromRound, cards: [] };
  const [session, setSession] = useState<PlayerSession>(() => {
    const study = adapter.load();
    const queue = buildFlashcardRoundQueue({
      cards,
      progress: study.cards,
      round: study.round,
      starred: study.starred,
      favoritesOnly: settings.favoritesOnly,
      hideMastered: settings.hideMastered,
      masteryThreshold,
      shuffle: settings.shuffle,
      seed,
    });
    const speakQueue = speakQueueFor(study, settings, study.speakRound ?? 1);
    return {
      study,
      round: queue.round,
      roundCards: queue.cards,
      speakRound: speakQueue.round,
      speakCards: speakQueue.cards,
    };
  });

  const missedQueuesFor = (
    study: FlashcardStudyState,
    nextSettings: FlashcardModeSettings,
    fromRound: number,
    fromSpeakRound: number,
    nextMissedOnly: boolean,
    forMode: FlashcardMode
  ): {
    useMissed: boolean;
    missedMain: FlashcardCard[];
    missedSpeak: FlashcardCard[];
  } => {
    const missedMain = nextMissedOnly
      ? buildMissedRoundCards(
          cards,
          study.cards,
          nextSettings.shuffle,
          `${seed}:missed:${fromRound}`
        )
      : [];
    const missedSpeak =
      nextMissedOnly && speakLanguage
        ? buildMissedRoundCards(
            cards.filter(isSpeakableCard),
            study.speak,
            nextSettings.shuffle,
            `${seed}:speak:missed:${fromSpeakRound}`
          )
        : [];
    // An empty pile drops back to every card, so a cleared pile never leaves an empty round.
    const useMissed =
      nextMissedOnly &&
      (forMode === 'speak' ? missedSpeak : missedMain).length > 0;
    return { useMissed, missedMain, missedSpeak };
  };

  const currentDeckSignature = cards.map(deckEntrySignature).join('\u0000');
  if (deckSignature !== currentDeckSignature) {
    setDeckSignature(currentDeckSignature);
    const queue = buildFlashcardRoundQueue({
      cards,
      progress: session.study.cards,
      round: session.round,
      starred: session.study.starred,
      favoritesOnly: settings.favoritesOnly,
      hideMastered: settings.hideMastered,
      masteryThreshold,
      shuffle: settings.shuffle,
      seed,
    });
    const speakQueue = speakQueueFor(
      session.study,
      settings,
      session.speakRound
    );
    // A set save mid-round keeps a missed-only round on the missed cards.
    const missed = missedQueuesFor(
      session.study,
      settings,
      session.round,
      session.speakRound,
      missedOnly,
      mode
    );
    if (missed.useMissed !== missedOnly) setMissedOnly(missed.useMissed);
    setSession({
      ...session,
      round: queue.round,
      roundCards: missed.useMissed ? missed.missedMain : queue.cards,
      speakRound: speakQueue.round,
      speakCards: missed.useMissed ? missed.missedSpeak : speakQueue.cards,
    });
  }

  useEffect(() => {
    const flush = (): void => {
      void adapter.flush();
    };
    document.addEventListener('visibilitychange', flush);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', flush);
      window.removeEventListener('pagehide', flush);
      void adapter.flush();
    };
  }, [adapter]);

  useEffect(() => {
    adapter.noteMode?.(mode);
  }, [adapter, mode]);

  const rebuildQueue = (
    study: FlashcardStudyState,
    nextSettings: FlashcardModeSettings,
    fromRound: number,
    fromSpeakRound: number = session.speakRound,
    nextMissedOnly: boolean = missedOnly,
    forMode: FlashcardMode = mode
  ): void => {
    const queue = buildFlashcardRoundQueue({
      cards,
      progress: study.cards,
      round: fromRound,
      starred: study.starred,
      favoritesOnly: nextSettings.favoritesOnly,
      hideMastered: nextSettings.hideMastered,
      masteryThreshold,
      shuffle: nextSettings.shuffle,
      seed,
    });
    const speakQueue = speakQueueFor(study, nextSettings, fromSpeakRound);
    const { useMissed, missedMain, missedSpeak } = missedQueuesFor(
      study,
      nextSettings,
      fromRound,
      fromSpeakRound,
      nextMissedOnly,
      forMode
    );
    setMissedOnly(useMissed);
    const nextStudy: FlashcardStudyState = { ...study, round: queue.round };
    // Speak's round is written only once it moves, so a set without Speak keeps today's state.
    if (speakLanguage && speakQueue.round !== (study.speakRound ?? 1)) {
      nextStudy.speakRound = speakQueue.round;
    }
    void adapter.flush(nextStudy);
    setSession({
      study: nextStudy,
      round: queue.round,
      roundCards: useMissed ? missedMain : queue.cards,
      speakRound: speakQueue.round,
      speakCards: useMissed ? missedSpeak : speakQueue.cards,
    });
  };

  const updateSettings = (updates: Partial<FlashcardModeSettings>): void => {
    const next = { ...settings, ...updates };
    setSettings(next);
    onSettingsChange?.(next);
    rebuildQueue(session.study, next, session.round);
  };

  const selectMode = (nextMode: FlashcardMode): void => {
    if (mode === nextMode) return;
    void adapter.flush(session.study);
    setMode(nextMode);
    rebuildQueue(
      session.study,
      settings,
      session.round,
      session.speakRound,
      missedOnly,
      nextMode
    );
  };

  const record = (cardId: string, correct: boolean): void => {
    const study = adapter.record(cardId, correct, session.round);
    setSession((current) => ({ ...current, study }));
  };

  const recordBatch = (
    answers: Array<{ cardId: string; correct: boolean }>
  ): void => {
    let study = session.study;
    for (const answer of answers) {
      study = adapter.record(answer.cardId, answer.correct, session.round);
    }
    setSession((current) => ({ ...current, study }));
  };

  const recordSpeak = (
    cardId: string,
    passed: boolean,
    accuracy: number,
    tries: number,
    tally: FlashcardSpeakTally
  ): void => {
    if (speakCheck) {
      const entry: FlashcardCheckWriteEntry = {
        response: '',
        attempts: Math.max(1, tries),
        done: true,
        passed,
      };
      setCheckLog((log) => ({ ...log, [cardId]: entry }));
      check?.onCheckWrite?.(cardId, entry);
    }
    const study = adapter.recordSpeak(
      cardId,
      passed,
      accuracy,
      tries,
      tally,
      session.speakRound
    );
    setSession((current) => ({ ...current, study }));
  };

  const star = (cardId: string): void => {
    const study = adapter.star(cardId);
    setSession((current) => ({ ...current, study }));
  };

  const advanceRound = (nextMissedOnly: boolean): void => {
    if (mode === 'speak') {
      rebuildQueue(
        session.study,
        settings,
        session.round,
        session.speakRound + 1,
        nextMissedOnly
      );
    } else {
      rebuildQueue(
        session.study,
        settings,
        session.round + 1,
        session.speakRound,
        nextMissedOnly
      );
    }
  };

  const nextRound = (): void => advanceRound(missedOnly);

  const toggleMissedOnly = (): void => {
    rebuildQueue(
      session.study,
      settings,
      session.round,
      session.speakRound,
      !missedOnly
    );
  };

  const recordTest = (test: {
    types: FlashcardTestType[];
    count: number;
    score: number;
  }): void => {
    adapter.recordTest?.(test);
  };

  const answerCheckWrite = (
    cardId: string,
    response: string,
    correct: boolean
  ): void => {
    const current = checkLog[cardId];
    const firstTry = !current || current.attempts === 0;
    const entry = checkWriteEntry(current, {
      response: firstTry ? response : current.response,
      attempts: (current?.attempts ?? 0) + 1,
      done: correct,
    });
    setCheckLog((log) => ({ ...log, [cardId]: entry }));
    check?.onCheckWrite?.(cardId, entry);
  };

  const answerCheckTest = (cardId: string, response: string): void => {
    const entry = checkWriteEntry(checkLog[cardId], { response });
    setCheckLog((log) => ({ ...log, [cardId]: entry }));
    check?.onCheckWrite?.(cardId, entry);
  };

  const flagCheckWrite = (cardId: string, response: string): void => {
    const current = checkLog[cardId];
    const entry = checkWriteEntry(current, {
      response: current && current.attempts > 0 ? current.response : response,
      flagged: true,
    });
    setCheckLog((log) => ({ ...log, [cardId]: entry }));
    check?.onCheckWrite?.(cardId, entry);
  };

  const submitCheck = (answerLog: FlashcardAnswerLogEntry[]): void => {
    if (!check || check.submitting) return;
    const flags = cards.flatMap((card) => {
      const entry = checkLog[card.id];
      return entry?.flagged
        ? [{ cardId: card.id, response: entry.response }]
        : [];
    });
    check.onSubmit({ answerLog, flags });
  };

  const restart = (): void => {
    const study = adapter.reset({ keepStarred: true });
    rebuildQueue(study, settings, 1, 1, false);
  };

  const resetProgress = (): void => {
    const study = adapter.reset();
    rebuildQueue(study, settings, 1, 1, false);
  };

  const testPool = useMemo(() => {
    const favorites = new Set(session.study.starred);
    return cards.filter(
      (card) =>
        (!settings.favoritesOnly || favorites.has(card.id)) &&
        (!settings.hideMastered ||
          !isFlashcardMastered(session.study.cards[card.id], masteryThreshold))
    );
  }, [
    cards,
    masteryThreshold,
    session.study,
    settings.favoritesOnly,
    settings.hideMastered,
  ]);

  const speaking = mode === 'speak' && speakLanguage !== null && Boolean(speak);
  const speakableCards = speaking ? cards.filter(isSpeakableCard) : [];
  const speakCheckDone = speakCheck && speakCheckFinished;
  const speakSettings: FlashcardSpeakStudentSettings | null = speak
    ? speak.locked
      ? speak
      : { ...speak, ...speakPrefs }
    : null;
  const progressCards = speaking ? speakableCards : cards;
  const mastered = countMasteredFlashcards(
    progressCards,
    speaking ? (session.study.speak ?? {}) : session.study.cards,
    masteryThreshold
  );
  const onRestart = adapter.canReset ? restart : undefined;
  const missedCount = missedEnabled
    ? speaking
      ? missedFlashcards(speakableCards, session.study.speak).length
      : missedFlashcards(cards, session.study.cards).length
    : 0;
  const roundMissed = missedEnabled
    ? {
        count: missedCount,
        only: missedOnly,
        onStudy: () => advanceRound(true),
        onStudyAll: () => advanceRound(false),
      }
    : undefined;
  const checkWriteDone =
    check?.mode === 'write' &&
    cards.length > 0 &&
    cards.every((card) => checkLog[card.id]?.done);
  const masteryPercent =
    progressCards.length > 0 ? (mastered / progressCards.length) * 100 : 0;
  const visibleModes = modes.filter((candidate) =>
    allowedModes.includes(candidate.id)
  );
  const iconSize = {
    width: 'min(17px, 4cqmin)',
    height: 'min(17px, 4cqmin)',
  };
  const modeKey = `${mode}:${missedOnly}:${session.round}:${session.roundCards.map((card) => card.id).join(',')}:${settings.showFirst}:${settings.strict}:${settings.testTypes.join(',')}:${settings.testCount}`;
  const testDraftKey = `${missedOnly}:${session.round}:${settings.showFirst}`;
  const speakKey = `speak:${missedOnly}:${session.speakRound}:${session.speakCards.map((card) => card.id).join(',')}`;

  const emptyView = (
    <div className="flex h-full items-center justify-center text-center">
      <section
        className={cx(
          'max-w-lg rounded-[min(24px,5cqmin)] border',
          dark
            ? 'border-white/15 bg-slate-950/55 text-white'
            : 'border-slate-200 bg-white text-slate-900'
        )}
        style={{ padding: 'min(28px, 6cqmin)' }}
      >
        <h2
          className="font-black"
          style={{
            fontSize: 'calc(min(24px, 6cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {t('flashcards.player.emptyTitle')}
        </h2>
        <p
          className={dark ? 'text-white/75' : 'text-slate-600'}
          style={{
            marginTop: 'min(8px, 2cqmin)',
            fontSize: 'calc(min(13px, 3.4cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {t('flashcards.player.emptyBody')}
        </p>
        {/* no-tour-anchor: student player */}
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="rounded-full bg-rose-600 font-black text-white focus-visible:outline-hidden focus-visible:ring-4 focus-visible:ring-rose-300"
          style={{
            marginTop: 'min(14px, 3cqmin)',
            padding: 'min(10px, 2.4cqmin) min(18px, 4cqmin)',
            fontSize: 'calc(min(12px, 3.2cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {t('flashcards.player.openSettings')}
        </button>
      </section>
    </div>
  );

  return (
    <div
      className={cx(
        'relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-transparent',
        dark ? 'text-white' : 'text-slate-900'
      )}
      style={{ containerType: 'size' }}
    >
      <header
        className={cx(
          'flex shrink-0 flex-wrap items-center border-b',
          dark
            ? 'border-white/10 bg-slate-950/35'
            : 'border-slate-200/80 bg-white/75'
        )}
        style={{
          gap: 'min(8px, 1.8cqmin)',
          padding: 'min(10px, 2.3cqmin) min(12px, 3cqmin)',
        }}
      >
        {onBack && (
          <button
            type="button"
            {...tourAttr('flashcards.present-back')}
            onClick={onBack}
            aria-label={t('flashcards.player.back')}
            className={cx(
              'rounded-full transition focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-rose-300',
              dark
                ? 'bg-white/10 text-white hover:bg-white/20'
                : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
            )}
            style={{ padding: 'min(8px, 1.8cqmin)' }}
          >
            <ArrowLeft aria-hidden="true" style={iconSize} />
          </button>
        )}

        <div
          className={cx(
            'flex items-center rounded-full',
            dark ? 'bg-white/10' : 'bg-slate-100'
          )}
          style={{ padding: 'min(3px, .7cqmin)', gap: 'min(2px, .5cqmin)' }}
          role="group"
          aria-label={t('flashcards.modes.label')}
        >
          {visibleModes.map((candidate) => {
            const Icon = candidate.icon;
            const selected = mode === candidate.id;
            return (
              <button
                key={candidate.id}
                type="button"
                {...tourFieldAttr(
                  'flashcards.present-mode',
                  'flashcards',
                  candidate.id
                )}
                onClick={() => selectMode(candidate.id)}
                aria-pressed={selected}
                className={cx(
                  'touch-target-expand inline-flex items-center rounded-full font-black transition focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-rose-300',
                  selected
                    ? 'bg-rose-600 text-white shadow-xs'
                    : dark
                      ? 'text-white hover:bg-white/10'
                      : 'text-slate-700 hover:bg-white'
                )}
                style={{
                  gap: 'min(5px, 1.1cqmin)',
                  padding: 'min(7px, 1.6cqmin) min(11px, 2.5cqmin)',
                  fontSize:
                    'calc(min(11px, 2.9cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                <Icon
                  style={{
                    width: 'min(15px, 3.5cqmin)',
                    height: 'min(15px, 3.5cqmin)',
                  }}
                />
                {t(candidate.labelKey)}
              </button>
            );
          })}
        </div>

        <div
          className="ml-auto flex min-w-0 items-center"
          style={{ gap: 'min(9px, 2cqmin)' }}
        >
          {missedEnabled && (missedCount > 0 || missedOnly) && (
            // no-tour-anchor: student study page only; Present mode never shows the pile
            <button
              type="button"
              onClick={toggleMissedOnly}
              aria-pressed={missedOnly}
              title={
                missedOnly
                  ? t('flashcards.missed.studyAll')
                  : t('flashcards.missed.study', { count: missedCount })
              }
              className={cx(
                'touch-target-expand relative inline-flex shrink-0 items-center rounded-full font-black transition focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-rose-300',
                missedOnly
                  ? 'bg-rose-600 text-white'
                  : dark
                    ? 'bg-white/10 text-white hover:bg-white/20'
                    : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
              )}
              style={{
                gap: 'min(5px, 1.1cqmin)',
                padding: 'min(7px, 1.6cqmin) min(11px, 2.5cqmin)',
                fontSize:
                  'calc(min(11px, 2.9cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              <CircleX
                aria-hidden="true"
                style={{
                  width: 'min(15px, 3.5cqmin)',
                  height: 'min(15px, 3.5cqmin)',
                }}
              />
              {t('flashcards.missed.button', { count: missedCount })}
            </button>
          )}
          {adapter.showsMarks && (
            <div className="min-w-[min(130px,28cqmin)]">
              <div
                className={cx(
                  'flex justify-between font-bold',
                  'gap-2',
                  dark ? 'text-white/75' : 'text-slate-600'
                )}
                style={{
                  fontSize:
                    'calc(min(10px, 2.7cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                <span>
                  {speaking
                    ? t('flashcards.speak.player.round', {
                        round: session.speakRound,
                      })
                    : t('flashcards.player.round', { round: session.round })}
                </span>
                <span>
                  {t(
                    speaking
                      ? 'flashcards.speak.player.mastered'
                      : 'flashcards.player.mastered',
                    { mastered, total: progressCards.length }
                  )}
                </span>
              </div>
              <div
                className={cx(
                  'overflow-hidden rounded-full',
                  dark ? 'bg-white/15' : 'bg-slate-200'
                )}
                style={{
                  height: 'min(5px, 1.1cqmin)',
                  marginTop: 'min(4px, .8cqmin)',
                }}
                aria-label={t(
                  speaking
                    ? 'flashcards.speak.player.masteryLabel'
                    : 'flashcards.player.masteryLabel',
                  { mastered, total: progressCards.length }
                )}
              >
                <div
                  className="h-full rounded-full bg-emerald-500 transition-[width] duration-200 motion-reduce:transition-none"
                  style={{ width: `${masteryPercent}%` }}
                />
              </div>
            </div>
          )}
          {showTextZoom && (
            <>
              <button
                type="button"
                {...tourAttr('flashcards.present-text-smaller')}
                onClick={() => changeTextZoom(-1)}
                disabled={zoomStep === 0}
                aria-label={t('flashcards.player.textSmaller')}
                title={t('flashcards.player.textSmaller')}
                className={textZoomButtonClass}
                style={{ padding: 'min(8px, 1.8cqmin)' }}
              >
                <AArrowDown aria-hidden="true" style={iconSize} />
              </button>
              <button
                type="button"
                {...tourAttr('flashcards.present-text-larger')}
                onClick={() => changeTextZoom(1)}
                disabled={zoomStep === TEXT_ZOOM_STEPS.length - 1}
                aria-label={t('flashcards.player.textLarger')}
                title={t('flashcards.player.textLarger')}
                className={textZoomButtonClass}
                style={{ padding: 'min(8px, 1.8cqmin)' }}
              >
                <AArrowUp aria-hidden="true" style={iconSize} />
              </button>
            </>
          )}
          <button
            type="button"
            {...tourAttr('flashcards.present-settings')}
            onClick={() => setSettingsOpen((open) => !open)}
            aria-label={t('flashcards.player.settings')}
            aria-expanded={settingsOpen}
            className={cx(
              'touch-target-expand rounded-full transition focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-rose-300',
              settingsOpen
                ? 'bg-rose-600 text-white'
                : dark
                  ? 'bg-white/10 text-white hover:bg-white/20'
                  : 'bg-slate-100 text-slate-800 hover:bg-slate-200'
            )}
            style={{ padding: 'min(8px, 1.8cqmin)' }}
          >
            <Settings aria-hidden="true" style={iconSize} />
          </button>
        </div>
      </header>

      <main
        className="min-h-0 flex-1 bg-transparent"
        style={{ padding: 'min(14px, 3cqmin)' }}
      >
        {check?.mode === 'write' ? (
          checkWriteDone ? (
            <CheckSubmitPanel
              mode="write"
              dark={dark}
              submitting={check.submitting}
              error={check.error}
              flaggedCount={
                cards.filter((card) => checkLog[card.id]?.flagged).length
              }
              onSubmit={() =>
                submitCheck(
                  cards.map((card) => ({
                    cardId: card.id,
                    response: checkLog[card.id]?.response ?? '',
                    attempts: Math.max(1, checkLog[card.id]?.attempts ?? 1),
                  }))
                )
              }
            />
          ) : (
            <WriteMode
              key="check-write"
              cards={[
                ...cards.filter((card) => !checkLog[card.id]?.attempts),
                ...cards.filter(
                  (card) =>
                    (checkLog[card.id]?.attempts ?? 0) > 0 &&
                    !checkLog[card.id]?.done
                ),
              ]}
              round={session.round}
              showFirst={settings.showFirst}
              termLanguage={termLanguage}
              definitionLanguage={definitionLanguage}
              strict={settings.strict}
              starred={session.study.starred}
              showMarks={adapter.showsMarks}
              dark={dark}
              onRecord={record}
              onStar={star}
              onNextRound={nextRound}
              check={{
                flaggedIds: cards
                  .filter((card) => checkLog[card.id]?.flagged)
                  .map((card) => card.id),
                onAnswer: answerCheckWrite,
                onFlag: flagCheckWrite,
              }}
            />
          )
        ) : check?.mode === 'test' ? (
          <TestMode
            key="check-test"
            cards={cards}
            round={session.round}
            showFirst={settings.showFirst}
            termLanguage={termLanguage}
            definitionLanguage={definitionLanguage}
            strict={settings.strict}
            testTypes={settings.testTypes}
            testCount={settings.testCount}
            dark={dark}
            seed={seed}
            questionBar={testQuestionBar}
            onRecordBatch={recordBatch}
            check={{
              submitting: check.submitting,
              error: check.error,
              onSubmit: submitCheck,
              answerChoices: check.answerChoices,
              initialAnswers: Object.fromEntries(
                Object.entries(checkLog).map(([cardId, entry]) => [
                  cardId,
                  entry.response,
                ])
              ),
              onAnswer: answerCheckTest,
            }}
          />
        ) : speakCheckDone && check && deckCards.some(isSpeakableCard) ? (
          <CheckSubmitPanel
            mode="speak"
            dark={dark}
            submitting={check.submitting}
            error={check.error}
            flaggedCount={0}
            onSubmit={() =>
              submitCheck(
                deckCards.filter(isSpeakableCard).map((card) => {
                  const entry = checkLog[card.id];
                  return {
                    cardId: card.id,
                    response: '',
                    type: 'speak' as const,
                    attempts: Math.max(1, entry?.attempts ?? 1),
                    passed: entry?.passed === true,
                  };
                })
              )
            }
          />
        ) : check?.mode === 'flashcards' && session.roundCards.length === 0 ? (
          <CheckSubmitPanel
            mode="flashcards"
            dark={dark}
            submitting={check.submitting}
            error={check.error}
            flaggedCount={0}
            onSubmit={() => submitCheck([])}
          />
        ) : speaking && speakLanguage && speakSettings ? (
          speakableCards.length === 0 ? (
            <div className="flex h-full items-center justify-center text-center">
              <section
                role="status"
                className={cx(
                  'max-w-lg rounded-[min(24px,5cqmin)] border',
                  dark
                    ? 'border-white/15 bg-slate-950/55 text-white'
                    : 'border-slate-200 bg-white text-slate-900'
                )}
                style={{ padding: 'min(28px, 6cqmin)' }}
              >
                <h2
                  className="font-black"
                  style={{
                    fontSize:
                      'calc(min(24px, 6cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  {t('flashcards.speak.player.allUnavailableTitle')}
                </h2>
                <p
                  className={dark ? 'text-white/75' : 'text-slate-600'}
                  style={{
                    marginTop: 'min(8px, 2cqmin)',
                    fontSize:
                      'calc(min(13px, 3.4cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  {t('flashcards.speak.player.allUnavailableBody')}
                </p>
              </section>
            </div>
          ) : !speakCheck && session.speakCards.length === 0 ? (
            emptyView
          ) : (
            <Suspense
              fallback={
                <p
                  role="status"
                  className="flex h-full items-center justify-center font-bold"
                  style={{
                    fontSize:
                      'calc(min(13px, 3.4cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  {t('flashcards.speak.setup.starting')}
                </p>
              }
            >
              <SpeakMode
                key={speakCheck ? 'check-speak' : speakKey}
                inCheck={speakCheck}
                cards={speakCheck ? speakCheckCards : session.speakCards}
                round={speakCheck ? 1 : session.speakRound}
                language={speakLanguage}
                settings={speakSettings}
                framed={framed}
                starred={session.study.starred}
                showMarks={adapter.showsMarks}
                dark={dark}
                onRecord={recordSpeak}
                onStar={star}
                onNextRound={
                  speakCheck ? () => setSpeakCheckFinished(true) : nextRound
                }
                onRestart={speakCheck ? undefined : onRestart}
                missed={roundMissed}
                onSaveHeard={onSaveHeard}
                paused={settingsOpen}
                autoContinue={!onSaveHeard && (speakPrefs.autoContinue ?? true)}
              />
            </Suspense>
          )
        ) : session.roundCards.length === 0 ? (
          emptyView
        ) : mode === 'flashcards' ? (
          <FlashcardsMode
            key={modeKey}
            cards={session.roundCards}
            round={session.round}
            showFirst={settings.showFirst}
            starred={session.study.starred}
            showMarks={adapter.showsMarks}
            dark={dark}
            textZoom={showTextZoom ? TEXT_ZOOM_STEPS[zoomStep] : 1}
            onRecord={record}
            onStar={star}
            onNextRound={nextRound}
            onRestart={onRestart}
            missed={roundMissed}
          />
        ) : mode === 'write' ? (
          <WriteMode
            key={modeKey}
            cards={session.roundCards}
            round={session.round}
            showFirst={settings.showFirst}
            termLanguage={termLanguage}
            definitionLanguage={definitionLanguage}
            strict={settings.strict}
            starred={session.study.starred}
            showMarks={adapter.showsMarks}
            dark={dark}
            onRecord={record}
            onStar={star}
            onNextRound={nextRound}
            onRestart={onRestart}
            missed={roundMissed}
          />
        ) : (
          <TestMode
            key={modeKey}
            cards={missedOnly ? session.roundCards : testPool}
            choiceCards={missedOnly ? cards : undefined}
            round={session.round}
            showFirst={settings.showFirst}
            termLanguage={termLanguage}
            definitionLanguage={definitionLanguage}
            strict={settings.strict}
            testTypes={settings.testTypes}
            testCount={settings.testCount}
            dark={dark}
            seed={seed}
            questionBar={testQuestionBar}
            onRecordBatch={recordBatch}
            onComplete={recordTest}
            draft={
              testDraft.key === testDraftKey ? testDraft.answers : undefined
            }
            onDraftChange={(cardId, type, response) =>
              setTestDraft((d) => ({
                key: testDraftKey,
                answers: {
                  ...(d.key === testDraftKey ? d.answers : {}),
                  [cardId]: { type, response },
                },
              }))
            }
            onDraftClear={() => setTestDraft({ key: '', answers: {} })}
          />
        )}
      </main>

      {settingsOpen && (
        <aside
          className={cx(
            'absolute inset-y-0 right-0 flex w-[min(360px,88%)] flex-col border-l shadow-2xl',
            dark
              ? 'border-white/15 bg-slate-950 text-white'
              : 'border-slate-200 bg-white text-slate-900'
          )}
          style={{ zIndex: 2 }}
          aria-label={t('flashcards.settings.title')}
        >
          <div
            className="flex items-center border-b border-current/10"
            style={{ padding: 'min(14px, 3.5cqmin)' }}
          >
            <h2
              className="font-black"
              style={{
                fontSize:
                  'calc(min(17px, 4cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {t('flashcards.settings.title')}
            </h2>
            <button
              type="button"
              {...tourAttr('flashcards.present-settings-close')}
              onClick={() => setSettingsOpen(false)}
              aria-label={t('flashcards.settings.close')}
              className={cx(
                'ml-auto rounded-full transition focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-rose-300',
                dark ? 'hover:bg-white/10' : 'hover:bg-slate-100'
              )}
              style={{ padding: 'min(7px, 1.5cqmin)' }}
            >
              <X aria-hidden="true" style={iconSize} />
            </button>
          </div>
          <div
            className="min-h-0 flex-1 overflow-y-auto"
            style={{ padding: 'min(14px, 3.5cqmin)' }}
          >
            {(locked || studyLocked) && (
              <p
                className={cx(
                  'rounded-xl font-bold',
                  dark
                    ? 'bg-white/10 text-white/80'
                    : 'bg-slate-100 text-slate-700'
                )}
                style={{
                  marginBottom: 'min(14px, 3cqmin)',
                  padding: 'min(10px, 2.3cqmin)',
                  fontSize:
                    'calc(min(11px, 3cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                {locked
                  ? t('flashcards.settings.lockedNote')
                  : t(
                      'flashcards.settings.studyLockedNote',
                      'Your teacher set these options.'
                    )}
              </p>
            )}
            <SettingsGroup label={t('flashcards.settings.cards')} dark={dark}>
              {adapter.showsMarks && !check && (
                <SegmentedSetting
                  label={t('flashcards.settings.study')}
                  value={settings.favoritesOnly ? 'favorites' : 'all'}
                  options={[
                    { value: 'all', label: t('flashcards.settings.all') },
                    {
                      value: 'favorites',
                      label: t('flashcards.settings.favoritesOnly'),
                    },
                  ]}
                  dark={dark}
                  onChange={(value) =>
                    updateSettings({ favoritesOnly: value === 'favorites' })
                  }
                />
              )}
              <SegmentedSetting
                label={t('flashcards.settings.showFirst')}
                value={settings.showFirst}
                options={[
                  {
                    value: 'term',
                    label: t('flashcards.settings.term'),
                    anchor: tourFieldAttr(
                      'flashcards.present-show-first',
                      'flashcards',
                      'term'
                    ),
                  },
                  {
                    value: 'definition',
                    label: t('flashcards.settings.definition'),
                    anchor: tourFieldAttr(
                      'flashcards.present-show-first',
                      'flashcards',
                      'definition'
                    ),
                  },
                ]}
                dark={dark}
                onChange={(value) =>
                  updateSettings({
                    showFirst: value === 'definition' ? 'definition' : 'term',
                  })
                }
                disabled={locked || studyLocked}
              />
              <ToggleSetting
                label={t('flashcards.settings.shuffle')}
                anchor={tourAttr('flashcards.present-shuffle')}
                checked={settings.shuffle}
                disabled={(locked && mode !== 'flashcards') || studyLocked}
                dark={dark}
                onChange={(checked) => updateSettings({ shuffle: checked })}
              />
              {adapter.showsMarks && (
                <ToggleSetting
                  label={t('flashcards.settings.hideMastered')}
                  checked={settings.hideMastered}
                  disabled={locked}
                  dark={dark}
                  onChange={(checked) =>
                    updateSettings({ hideMastered: checked })
                  }
                />
              )}
            </SettingsGroup>

            {(mode === 'write' || mode === 'test') && (
              <SettingsGroup
                label={t('flashcards.settings.answers')}
                dark={dark}
              >
                <ToggleSetting
                  label={t('flashcards.settings.strict')}
                  description={t('flashcards.settings.strictHelp')}
                  checked={settings.strict}
                  disabled={locked || studyLocked}
                  dark={dark}
                  onChange={(checked) => updateSettings({ strict: checked })}
                />
              </SettingsGroup>
            )}

            {speaking && speakSettings && (
              <SettingsGroup label={t('flashcards.modes.speak')} dark={dark}>
                {speak?.locked && (
                  <p
                    className={cx(
                      'rounded-xl font-bold',
                      dark
                        ? 'bg-white/10 text-white/80'
                        : 'bg-slate-100 text-slate-700'
                    )}
                    style={{
                      padding: 'min(10px, 2.3cqmin)',
                      fontSize:
                        'calc(min(11px, 3cqmin) * var(--widget-text-scale, 1))',
                    }}
                  >
                    {t('flashcards.speak.player.lockedSettings')}
                  </p>
                )}
                <SelectSetting
                  label={t('flashcards.speak.editor.attempts')}
                  anchor={tourAttr('flashcards.present-speak-attempts')}
                  value={speakSettings.attempts}
                  min={SPEAK_ATTEMPTS_MIN}
                  max={SPEAK_ATTEMPTS_MAX}
                  disabled={Boolean(speak?.locked)}
                  dark={dark}
                  onChange={(attempts) =>
                    setSpeakPrefs((prefs) => ({
                      ...prefs,
                      attempts: clampSpeakAttempts(attempts),
                    }))
                  }
                />
                <ToggleSetting
                  label={t('flashcards.speak.editor.example')}
                  anchor={tourAttr('flashcards.present-speak-example')}
                  checked={speakSettings.example}
                  disabled={Boolean(speak?.locked)}
                  dark={dark}
                  onChange={(example) =>
                    setSpeakPrefs((prefs) => ({ ...prefs, example }))
                  }
                />
                <ToggleSetting
                  label={t('flashcards.speak.player.autoContinue')}
                  anchor={tourAttr('flashcards.present-speak-auto-continue')}
                  checked={speakPrefs.autoContinue ?? true}
                  dark={dark}
                  onChange={(autoContinue) =>
                    setSpeakPrefs((prefs) => ({ ...prefs, autoContinue }))
                  }
                />
              </SettingsGroup>
            )}

            {mode === 'test' && (
              <SettingsGroup label={t('flashcards.settings.test')} dark={dark}>
                {(['mc', 'fib'] satisfies FlashcardTestType[]).map((type) => {
                  const disabled = type === 'mc' && testPool.length < 4;
                  const checked = settings.testTypes.includes(type);
                  return (
                    <ToggleSetting
                      key={type}
                      label={t(
                        type === 'mc'
                          ? 'flashcards.settings.multipleChoice'
                          : 'flashcards.settings.fillBlank'
                      )}
                      description={
                        disabled
                          ? t('flashcards.settings.mcNeedsFour')
                          : undefined
                      }
                      checked={checked && !disabled}
                      disabled={disabled || locked || studyLocked}
                      dark={dark}
                      onChange={(nextChecked) => {
                        const nextTypes = nextChecked
                          ? [...settings.testTypes, type]
                          : settings.testTypes.filter(
                              (current) => current !== type
                            );
                        if (nextTypes.length > 0) {
                          updateSettings({
                            testTypes: [...new Set(nextTypes)],
                          });
                        }
                      }}
                    />
                  );
                })}
                <QuestionCountSetting
                  label={t('flashcards.settings.questions')}
                  allLabel={t('flashcards.settings.allCount', {
                    count: testPool.length,
                  })}
                  poolSize={testPool.length}
                  value={settings.testCount}
                  dark={dark}
                  disabled={locked}
                  onChange={(testCount) => updateSettings({ testCount })}
                />
              </SettingsGroup>
            )}

            {adapter.showsMarks && adapter.canReset && (
              // no-tour-anchor: reset shows only with progress marks, which the board and admin panel never have
              <button
                type="button"
                onClick={resetProgress}
                className={cx(
                  'flex w-full items-center justify-center rounded-xl border font-black transition focus-visible:outline-hidden focus-visible:ring-4 focus-visible:ring-rose-300',
                  dark
                    ? 'border-rose-300/30 bg-rose-400/10 text-rose-100 hover:bg-rose-400/20'
                    : 'border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100'
                )}
                style={{
                  gap: 'min(7px, 1.5cqmin)',
                  marginTop: 'min(18px, 4cqmin)',
                  padding: 'min(11px, 2.5cqmin)',
                  fontSize:
                    'calc(min(12px, 3.2cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                <RotateCcw aria-hidden="true" style={iconSize} />
                {t('flashcards.settings.reset')}
              </button>
            )}
          </div>
        </aside>
      )}
    </div>
  );
};

const SettingsGroup: React.FC<{
  label: string;
  dark: boolean;
  children: React.ReactNode;
}> = ({ label, dark, children }) => (
  <section style={{ marginBottom: 'min(20px, 4.5cqmin)' }}>
    <SectionLabel
      as="h3"
      size="inherit"
      weight="black"
      tone={dark ? 'onDarkCyan' : 'rose'}
      space="none"
      style={{
        marginBottom: 'min(9px, 2cqmin)',
        fontSize: 'calc(min(10px, 2.7cqmin) * var(--widget-text-scale, 1))',
      }}
    >
      {label}
    </SectionLabel>
    <div className="grid" style={{ gap: 'min(10px, 2.3cqmin)' }}>
      {children}
    </div>
  </section>
);

const SegmentedSetting: React.FC<{
  label: string;
  value: string;
  options: Array<{ value: string; label: string; anchor?: TourAnchorAttrs }>;
  dark: boolean;
  disabled?: boolean;
  onChange: (value: string) => void;
}> = ({ label, value, options, dark, disabled = false, onChange }) => (
  <div>
    <div
      className="font-bold"
      style={{
        marginBottom: 'min(5px, 1cqmin)',
        fontSize: 'calc(min(11px, 3cqmin) * var(--widget-text-scale, 1))',
      }}
    >
      {label}
    </div>
    <div
      className={cx(
        'flex flex-wrap rounded-xl',
        dark ? 'bg-white/10' : 'bg-slate-100'
      )}
      style={{ gap: 'min(3px, .7cqmin)', padding: 'min(3px, .7cqmin)' }}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          {...option.anchor}
          onClick={() => onChange(option.value)}
          aria-pressed={value === option.value}
          disabled={disabled}
          className={cx(
            'flex-1 rounded-lg font-bold transition focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-rose-300 disabled:cursor-not-allowed disabled:opacity-60',
            value === option.value
              ? 'bg-rose-600 text-white shadow-xs'
              : dark
                ? 'text-white hover:bg-white/10'
                : 'text-slate-700 hover:bg-white'
          )}
          style={{
            padding: 'min(7px, 1.7cqmin)',
            fontSize: 'calc(min(10px, 2.8cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {option.label}
        </button>
      ))}
    </div>
  </div>
);

const QuestionCountSetting: React.FC<{
  label: string;
  allLabel: string;
  poolSize: number;
  value: number | 'all';
  dark: boolean;
  disabled?: boolean;
  onChange: (value: number | 'all') => void;
}> = ({
  label,
  allLabel,
  poolSize,
  value,
  dark,
  disabled = false,
  onChange,
}) => {
  const isAll = value === 'all';
  const bounded = Math.max(1, poolSize);

  return (
    <div>
      <div
        className="font-bold"
        style={{
          marginBottom: 'min(5px, 1cqmin)',
          fontSize: 'calc(min(11px, 3cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        {label}
      </div>
      <div className="flex items-stretch" style={{ gap: 'min(6px, 1.4cqmin)' }}>
        {/* no-tour-anchor: Test mode only; the board and admin panel never allow it */}
        <input
          type="number"
          inputMode="numeric"
          min={1}
          max={bounded}
          step={1}
          aria-label={label}
          value={isAll ? bounded : value}
          disabled={disabled}
          onChange={(event) => {
            const parsed = Number.parseInt(event.target.value, 10);
            if (!Number.isFinite(parsed)) return;
            onChange(Math.min(bounded, Math.max(1, parsed)));
          }}
          className={cx(
            'w-0 min-w-0 flex-1 rounded-lg border-2 text-center font-bold outline-hidden transition focus:ring-4 disabled:cursor-not-allowed disabled:opacity-60',
            dark
              ? 'border-white/15 bg-white/10 text-white focus:border-cyan-300 focus:ring-cyan-300/20'
              : 'border-slate-200 bg-white text-slate-900 focus:border-rose-400 focus:ring-rose-200'
          )}
          style={{
            padding: 'min(7px, 1.7cqmin)',
            fontSize: '16px',
          }}
        />
        {/* no-tour-anchor: Test mode only; the board and admin panel never allow it */}
        <button
          type="button"
          onClick={() => onChange('all')}
          aria-pressed={isAll}
          disabled={disabled}
          className={cx(
            'shrink-0 rounded-lg font-bold transition focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-rose-300 disabled:cursor-not-allowed disabled:opacity-60',
            isAll
              ? 'bg-rose-600 text-white shadow-xs'
              : dark
                ? 'bg-white/10 text-white hover:bg-white/20'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
          )}
          style={{
            padding: 'min(7px, 1.7cqmin) min(11px, 2.5cqmin)',
            fontSize: 'calc(min(10px, 2.8cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {allLabel}
        </button>
      </div>
    </div>
  );
};

const SelectSetting: React.FC<{
  label: string;
  anchor?: TourAnchorAttrs;
  value: number;
  min: number;
  max: number;
  dark: boolean;
  disabled?: boolean;
  onChange: (value: number) => void;
}> = ({ label, anchor, value, min, max, dark, disabled = false, onChange }) => (
  <label className="flex items-center" style={{ gap: 'min(10px, 2.2cqmin)' }}>
    <span
      className="min-w-0 flex-1 font-bold"
      style={{
        fontSize: 'calc(min(11px, 3cqmin) * var(--widget-text-scale, 1))',
      }}
    >
      {label}
    </span>
    <select
      {...anchor}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(Number(event.target.value))}
      className={cx(
        'rounded-lg border-2 font-bold outline-hidden transition focus:ring-4 disabled:cursor-not-allowed disabled:opacity-60',
        dark
          ? 'border-white/15 bg-slate-900 text-white focus:border-cyan-300 focus:ring-cyan-300/20'
          : 'border-slate-200 bg-white text-slate-900 focus:border-rose-400 focus:ring-rose-200'
      )}
      style={{
        padding: 'min(6px, 1.5cqmin) min(8px, 2cqmin)',
        fontSize: 'calc(min(12px, 3.2cqmin) * var(--widget-text-scale, 1))',
      }}
    >
      {Array.from({ length: max - min + 1 }, (_, index) => min + index).map(
        (option) => (
          <option key={option} value={option}>
            {option}
          </option>
        )
      )}
    </select>
  </label>
);

const ToggleSetting: React.FC<{
  label: string;
  anchor?: TourAnchorAttrs;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  dark: boolean;
  onChange: (checked: boolean) => void;
}> = ({
  label,
  anchor,
  description,
  checked,
  disabled = false,
  dark,
  onChange,
}) => (
  <label
    {...anchor}
    className={cx(
      'flex items-center rounded-xl border',
      disabled && 'opacity-50',
      dark ? 'border-white/10 bg-white/5' : 'border-slate-200 bg-slate-50'
    )}
    style={{ gap: 'min(10px, 2.2cqmin)', padding: 'min(10px, 2.3cqmin)' }}
  >
    <span className="min-w-0 flex-1">
      <span
        className="block font-bold"
        style={{
          fontSize: 'calc(min(11px, 3cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        {label}
      </span>
      {description && (
        <span
          className={cx('block', dark ? 'text-white/65' : 'text-slate-600')}
          style={{
            marginTop: 'min(2px, .5cqmin)',
            fontSize: 'calc(min(9px, 2.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {description}
        </span>
      )}
    </span>
    {/* no-tour-anchor: the anchor sits on the wrapping label so the spotlight covers the visible switch */}
    <input
      type="checkbox"
      className="sr-only"
      checked={checked}
      disabled={disabled}
      onChange={(event) => onChange(event.target.checked)}
    />
    <span
      aria-hidden="true"
      className={cx(
        'relative shrink-0 rounded-full transition-colors',
        checked ? 'bg-rose-600' : dark ? 'bg-white/20' : 'bg-slate-300'
      )}
      style={{ width: 'min(38px, 9cqmin)', height: 'min(22px, 5cqmin)' }}
    >
      <span
        className="absolute rounded-full bg-white shadow-xs transition-transform"
        style={{
          width: 'min(16px, 3.8cqmin)',
          height: 'min(16px, 3.8cqmin)',
          left: 'min(3px, .7cqmin)',
          top: 'min(3px, .7cqmin)',
          transform: checked ? 'translateX(min(16px, 3.8cqmin))' : undefined,
        }}
      />
    </span>
  </label>
);
