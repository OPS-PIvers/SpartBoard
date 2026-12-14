// Admin "Words to check" across every Speak assignment, with Hear it and a practice run per word.
import { Button } from '@/components/common/Button';
import React, {
  Suspense,
  lazy,
  useEffect,
  useEffectEvent,
  useState,
  useSyncExternalStore,
} from 'react';
import { useTranslation } from 'react-i18next';
import { httpsCallable } from 'firebase/functions';
import { Mic, RefreshCw, Volume2, Wrench } from 'lucide-react';
import { FlashcardsSpeakWordFix } from './FlashcardsSpeakWordFix';
import {
  readSpeakSpelling,
  saveSpeakWordFix,
  type ReadSpeakSpelling,
  type SaveSpeakWordFix,
} from './speakWordFixStore';
import { useSpeakWordFixes } from '@/hooks/useSpeakWordFixes';
import {
  MAX_ACCEPTED_PER_WORD,
  type SpeakWordFix,
  type SpeakWordFixes,
} from '@/utils/pronunciation/wordFixes';
import { functions } from '@/config/firebase';
import type {
  FlashcardCard,
  FlashcardSpeakReference,
  FlashcardSpeakStudentSettings,
  SpeakLanguage,
} from '@/types';
import { tourFieldAttr } from '@/config/tourAnchors';
import { Modal } from '@/components/common/Modal';
import { MemoryFlashcardAdapter } from '@/components/flashcards/adapters';
import {
  hearIt,
  hearItVoice,
  speechAvailable,
  subscribeVoices,
} from '@/utils/pronunciation/hearIt';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Spinner } from '@/components/common/Spinner';

export interface SpeakWordToCheck {
  key: string;
  language: SpeakLanguage;
  term: string;
  definition: string;
  students: number;
  missed: number;
  assignments: number;
  card: FlashcardCard;
  termLanguage: string;
  definitionLanguage: string;
  settings: FlashcardSpeakStudentSettings & { locked?: boolean };
}

export interface SpeakWordsToCheckResult {
  asOf: number;
  assignments: number;
  truncated: boolean;
  words: SpeakWordToCheck[];
}

export type LoadSpeakWordsToCheck = () => Promise<SpeakWordsToCheckResult>;

const callList: LoadSpeakWordsToCheck = async () =>
  (
    await httpsCallable<Record<string, never>, SpeakWordsToCheckResult>(
      functions,
      'listSpeakWordsToCheckV1',
      // The server may take its full 120 s on a large district.
      { timeout: 125_000 }
    )({})
  ).data;

// The player is only needed once an admin opens a word.
const FlashcardPlayer = lazy(() =>
  import('@/components/flashcards/FlashcardPlayer').then((m) => ({
    default: m.FlashcardPlayer,
  }))
);

const voicesSnapshot = () =>
  speechAvailable() ? window.speechSynthesis.getVoices().length : 0;

const WordTryModal: React.FC<{
  word: SpeakWordToCheck;
  fixes: SpeakWordFixes;
  onSaveHeard: (refs: FlashcardSpeakReference[]) => Promise<void>;
  onClose: () => void;
}> = ({ word, fixes, onSaveHeard, onClose }) => {
  const [adapter] = useState(() => new MemoryFlashcardAdapter());
  // A skipped word still opens here, so an admin can check it before turning Speak back on.
  const ownFix = fixes[word.key];
  const playFixes = ownFix?.skip
    ? { ...fixes, [word.key]: { ...ownFix, skip: false } }
    : fixes;
  return (
    <Modal
      isOpen
      onClose={onClose}
      title={word.term}
      maxWidth="max-w-3xl"
      zIndex="z-modal-deep"
      contentClassName="px-6 pb-6"
    >
      <div
        className="overflow-hidden rounded-xl border border-slate-200"
        style={{ height: 'min(560px, 70vh)', containerType: 'size' }}
      >
        <Suspense fallback={null}>
          <FlashcardPlayer
            cards={[word.card]}
            termLanguage={word.termLanguage}
            definitionLanguage={word.definitionLanguage}
            adapter={adapter}
            speak={{ ...word.settings, example: true, locked: true }}
            allowedModes={['speak']}
            speakFixes={playFixes}
            onSaveHeard={(_cardId, refs) => onSaveHeard(refs)}
          />
        </Suspense>
      </div>
    </Modal>
  );
};

// A word's fix entry as it would be saved, or null when there is nothing left to fix.
const fixEntry = (
  word: SpeakWordToCheck,
  draft: Pick<SpeakWordFix, 'accepted' | 'skip'>
): SpeakWordFix | null =>
  draft.skip || draft.accepted.length > 0
    ? {
        language: word.language,
        term: word.term,
        skip: draft.skip,
        accepted: draft.accepted.slice(-MAX_ACCEPTED_PER_WORD),
        updatedAt: Date.now(),
      }
    : null;

export const FlashcardsSpeakWordsToCheck: React.FC<{
  load?: LoadSpeakWordsToCheck;
  /** Tests pass these; the panel otherwise reads and writes admin_settings. */
  fixesOverride?: SpeakWordFixes;
  saveFix?: SaveSpeakWordFix;
  readSpelling?: ReadSpeakSpelling;
}> = ({
  load = callList,
  fixesOverride,
  saveFix = saveSpeakWordFix,
  readSpelling = readSpeakSpelling,
}) => {
  const liveFixes = useSpeakWordFixes(fixesOverride === undefined);
  const fixes = fixesOverride ?? liveFixes;
  const { t } = useTranslation();
  const [result, setResult] = useState<SpeakWordsToCheckResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [trying, setTrying] = useState<SpeakWordToCheck | null>(null);
  const [fixing, setFixing] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState<string | null>(null);
  // Chrome fills the voice list in after load, so Hear it re-checks when it changes.
  useSyncExternalStore(subscribeVoices, voicesSnapshot, () => 0);

  const fetchWords = useEffectEvent(() => load());

  useEffect(() => {
    let live = true;
    fetchWords()
      .then((next) => {
        if (!live) return;
        setResult(next);
        setFailed(false);
      })
      .catch((err: unknown) => {
        console.error('[FlashcardsSpeakWordsToCheck] load:', err);
        if (live) setFailed(true);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [reloadKey]);

  const refresh = () => {
    setLoading(true);
    setReloadKey((k) => k + 1);
  };

  const words = result?.words ?? [];

  return (
    <section className="space-y-3" data-testid="speak-words-to-check">
      <div className="flex items-start justify-between gap-3">
        <div>
          <SectionLabel
            as="h3"
            size="sm"
            weight="black"
            tone="strong"
            space="none"
          >
            {t('flashcards.speak.admin.wordsToCheck.title')}
          </SectionLabel>
          <p className="mt-1 text-sm text-slate-600">
            {t('flashcards.speak.admin.wordsToCheck.intro')}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {t('flashcards.speak.admin.wordsToCheck.rule')}
          </p>
        </div>
        <Button
          type="button"
          {...tourFieldAttr(
            'admin.widget-config.field',
            'flashcards',
            'speak-words-to-check-refresh'
          )}
          onClick={refresh}
          disabled={loading}
          variant="outline"
          textCase="sentence"
          size="sm"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`}
            aria-hidden
          />
          {t('flashcards.speak.admin.wordsToCheck.refresh')}
        </Button>
      </div>

      {failed && result && (
        <p className="text-sm font-medium text-brand-red-primary">
          {t('flashcards.speak.admin.wordsToCheck.failed')}
        </p>
      )}

      {loading && !result ? (
        <div className="flex items-center gap-2 text-sm text-slate-500">
          <Spinner size="sm" />
          {t('common.loading')}
        </div>
      ) : failed && !result ? (
        <p className="text-sm font-medium text-brand-red-primary">
          {t('flashcards.speak.admin.wordsToCheck.failed')}
        </p>
      ) : words.length === 0 ? (
        <p className="text-sm text-slate-500">
          {t('flashcards.speak.admin.wordsToCheck.empty')}
        </p>
      ) : (
        <ul className="divide-y divide-slate-200 border-y border-slate-200">
          {words.map((word) => {
            const dialect = word.settings.dialects?.[0] ?? word.termLanguage;
            const canHear = hearItVoice(dialect) !== null;
            return (
              <li
                key={word.key}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div
                    lang={word.termLanguage}
                    className="truncate text-sm font-bold text-slate-800"
                  >
                    {word.term}
                  </div>
                  <div className="truncate text-xs text-slate-500">
                    {[
                      word.definition,
                      t(`flashcards.speak.admin.languages.${word.language}`),
                      t('flashcards.speak.admin.wordsToCheck.assignments', {
                        count: word.assignments,
                      }),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                </div>
                {fixes[word.key] && (
                  <span className="text-xs font-bold text-slate-500">
                    {fixes[word.key].skip
                      ? t('flashcards.speak.admin.wordsToCheck.skipped')
                      : t('flashcards.speak.admin.wordsToCheck.fixed')}
                  </span>
                )}
                <span className="text-sm font-black tabular-nums text-rose-700">
                  {t('flashcards.speak.admin.wordsToCheck.missed', {
                    missed: word.missed,
                    students: word.students,
                  })}
                </span>
                <span className="flex gap-2">
                  <Button
                    type="button"
                    {...tourFieldAttr(
                      'admin.widget-config.field',
                      'flashcards',
                      'speak-words-to-check-hear'
                    )}
                    disabled={!canHear}
                    onClick={() => hearIt(word.term, dialect)}
                    variant="outline"
                    textCase="sentence"
                    size="sm"
                  >
                    <Volume2 className="h-3.5 w-3.5" aria-hidden />
                    {t('flashcards.speak.player.hearIt')}
                  </Button>
                  <Button
                    type="button"
                    {...tourFieldAttr(
                      'admin.widget-config.field',
                      'flashcards',
                      'speak-words-to-check-say'
                    )}
                    onClick={() => setTrying(word)}
                    variant="outline"
                    textCase="sentence"
                    size="sm"
                  >
                    <Mic className="h-3.5 w-3.5" aria-hidden />
                    {t('flashcards.speak.admin.wordsToCheck.sayIt')}
                  </Button>
                  <Button
                    type="button"
                    aria-expanded={fixing === word.key}
                    {...tourFieldAttr(
                      'admin.widget-config.field',
                      'flashcards',
                      'speak-words-to-check-fix'
                    )}
                    onClick={() => {
                      setSavedKey(null);
                      setFixing((k) => (k === word.key ? null : word.key));
                    }}
                    variant="outline"
                    textCase="sentence"
                    size="sm"
                  >
                    <Wrench className="h-3.5 w-3.5" aria-hidden />
                    {t('flashcards.speak.admin.wordsToCheck.fix')}
                  </Button>
                </span>
                {fixing === word.key && (
                  <FlashcardsSpeakWordFix
                    key={fixes[word.key]?.updatedAt ?? 0}
                    dialect={dialect}
                    saved={fixes[word.key] ?? { accepted: [], skip: false }}
                    readSpelling={(spelling) =>
                      readSpelling(word.language, spelling)
                    }
                    justSaved={savedKey === word.key}
                    onSave={async (draft) => {
                      setSavedKey(null);
                      await saveFix(word.key, fixEntry(word, draft));
                      setSavedKey(word.key);
                    }}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}

      {result?.truncated && (
        <p className="text-xs text-slate-500">
          {t('flashcards.speak.admin.wordsToCheck.truncated')}
        </p>
      )}

      {trying && (
        <WordTryModal
          word={trying}
          fixes={fixes}
          onClose={() => setTrying(null)}
          onSaveHeard={(refs) => {
            const saved = fixes[trying.key];
            return saveFix(
              trying.key,
              fixEntry(trying, {
                skip: saved?.skip ?? false,
                accepted: [
                  ...(saved?.accepted ?? []),
                  {
                    id: `r${Date.now().toString(36)}`,
                    kind: 'recording',
                    refs,
                    addedAt: Date.now(),
                  },
                ],
              })
            );
          }}
        />
      )}
    </section>
  );
};
