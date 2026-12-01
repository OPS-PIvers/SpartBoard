import React, { useMemo } from 'react';
import type { FlashcardSession, SpeakLanguage } from '@/types';
import { speakSoundName } from '@/config/pronunciationSoundNames';
import {
  aggregateSpeakRows,
  buildSpeakRows,
  mostForgivenSounds,
  mostMissedSounds,
  speakClassSounds,
  speakWordsToCheck,
  type FlashcardResultRecord,
  type FlashcardSpeakRow,
} from '@/utils/flashcardResults';
import {
  ResultsDrillRow,
  ResultsSummaryCard,
} from '@/components/widgets/QuizWidget/components/results/ResultsHome';
import {
  RosterRow,
  RosterScorePill,
} from '@/components/widgets/QuizWidget/components/monitor/RosterParts';
import { ResultsSection, SectionEmpty } from './resultsShared';

interface FlashcardSpeakResultsProps {
  session: FlashcardSession;
  results: FlashcardResultRecord[];
  language: SpeakLanguage;
  nameFor: (studentUid: string) => string;
}

const NEVER_RAN = '—';

const LIST_STYLE = {
  gap: 'min(6px, 1.5cqmin)',
  padding: 'min(8px, 2cqmin)',
} as const;

const SPEAK_BARS: {
  key: 'mastered' | 'inProgress' | 'notStarted';
  label: string;
  className: string;
}[] = [
  { key: 'mastered', label: 'Said well', className: 'bg-emerald-500' },
  { key: 'inProgress', label: 'In progress', className: 'bg-amber-500' },
  { key: 'notStarted', label: 'Not started', className: 'bg-slate-300' },
];

// Results copy stays English like the rest of Study results, so sound names do too.
const soundLabel = (language: SpeakLanguage, token: string): string => {
  const { name, example } = speakSoundName(language, token, 'en');
  return example ? `${name}, as in ${example}` : name;
};

const SpeakBar: React.FC<{ row: FlashcardSpeakRow }> = ({ row }) => {
  if (row.total === 0) return null;
  return (
    <div
      className="flex w-full overflow-hidden rounded-full bg-slate-100"
      style={{ height: 'min(8px, 2cqmin)' }}
      role="img"
      aria-label={SPEAK_BARS.map((bar) => `${bar.label} ${row[bar.key]}`).join(
        ', '
      )}
    >
      {SPEAK_BARS.map((bar) =>
        row[bar.key] === 0 ? null : (
          <span
            key={bar.key}
            className={bar.className}
            style={{ width: `${(row[bar.key] / row.total) * 100}%` }}
          />
        )
      )}
    </div>
  );
};

export const FlashcardSpeakResults: React.FC<FlashcardSpeakResultsProps> = ({
  session,
  results,
  language,
  nameFor,
}) => {
  const rows = useMemo(
    () => buildSpeakRows(session, results, language),
    [language, results, session]
  );
  const sortedRows = useMemo(
    () =>
      [...rows].sort(
        (a, b) =>
          Number(b.ran) - Number(a.ran) ||
          b.masteredPercent - a.masteredPercent ||
          nameFor(a.studentUid).localeCompare(nameFor(b.studentUid))
      ),
    [nameFor, rows]
  );
  const aggregate = useMemo(() => aggregateSpeakRows(rows), [rows]);
  const classSounds = useMemo(
    () => speakClassSounds(results, language),
    [language, results]
  );
  const missed = useMemo(() => mostMissedSounds(classSounds), [classSounds]);
  const forgiven = useMemo(
    () => mostForgivenSounds(classSounds),
    [classSounds]
  );
  const wordsToCheck = useMemo(
    () => speakWordsToCheck(session, results),
    [results, session]
  );
  const anyoneRan = aggregate.ran > 0;

  return (
    <div
      className="flex flex-col"
      style={{ gap: 'min(16px, 3.5cqmin)' }}
      data-testid="flashcard-speak-results"
    >
      <ResultsSummaryCard
        label="Said well"
        value={
          anyoneRan
            ? `${Math.round(aggregate.averageMasteredPercent)}%`
            : NEVER_RAN
        }
        detail={`${aggregate.ran} started · ${aggregate.notRan} not started`}
      />

      {wordsToCheck.length > 0 && (
        <ResultsSection title="Words to check" count={wordsToCheck.length}>
          <SectionEmpty message="Most students who attempted these missed them. Check the card's pronunciation." />
          <div className="flex flex-col" style={LIST_STYLE}>
            {wordsToCheck.map((word) => (
              <ResultsDrillRow
                key={word.card.id}
                label={word.card.term}
                secondary={word.card.definition}
                detail={`${word.failed}/${word.tried}`}
                tone="danger"
              />
            ))}
          </div>
        </ResultsSection>
      )}

      <ResultsSection title="Students" count={sortedRows.length}>
        {sortedRows.length === 0 ? (
          <SectionEmpty message="No student has opened this assignment yet." />
        ) : (
          <div className="flex flex-col" style={LIST_STYLE}>
            {sortedRows.map((row) => (
              <RosterRow
                key={row.studentUid}
                name={nameFor(row.studentUid)}
                muted={!row.ran}
                below={
                  row.ran || row.missedSounds.length > 0 ? (
                    <div
                      className="flex flex-col"
                      style={{
                        gap: 'min(4px, 1cqmin)',
                        padding: '0 min(10px, 2.5cqmin) min(8px, 2cqmin)',
                      }}
                    >
                      {row.ran && <SpeakBar row={row} />}
                      {row.ran && (
                        <div
                          className="truncate text-brand-gray-primary"
                          style={{
                            fontSize:
                              'calc(min(11px, 3.2cqmin) * var(--widget-text-scale, 1))',
                          }}
                        >
                          {SPEAK_BARS.map(
                            (bar) => `${bar.label} ${row[bar.key]}`
                          ).join(' · ')}
                        </div>
                      )}
                      {row.missedSounds.length > 0 && (
                        <div
                          className="truncate text-brand-gray-dark"
                          style={{
                            fontSize:
                              'calc(min(11px, 3.2cqmin) * var(--widget-text-scale, 1))',
                          }}
                        >
                          <span className="font-bold">Sounds to practice:</span>{' '}
                          {row.missedSounds
                            .map(
                              (token) =>
                                speakSoundName(language, token, 'en').name
                            )
                            .join(', ')}
                        </div>
                      )}
                    </div>
                  ) : undefined
                }
              >
                <RosterScorePill
                  score={row.ran ? Math.round(row.masteredPercent) : null}
                  suffix="%"
                />
              </RosterRow>
            ))}
          </div>
        )}
      </ResultsSection>

      <ResultsSection title="Sounds missed most" count={missed.length}>
        {!anyoneRan ? (
          <SectionEmpty message="No one has practiced aloud yet." />
        ) : missed.length === 0 ? (
          <SectionEmpty message="No misses recorded yet." />
        ) : (
          <div className="flex flex-col" style={LIST_STYLE}>
            {missed.map((sound) => (
              <ResultsDrillRow
                key={sound.token}
                label={soundLabel(language, sound.token)}
                detail={`${sound.m}/${sound.n}`}
                tone="danger"
              />
            ))}
          </div>
        )}
      </ResultsSection>

      {forgiven.length > 0 && (
        <ResultsSection title="Sounds let go most" count={forgiven.length}>
          <div className="flex flex-col" style={LIST_STYLE}>
            {forgiven.map((sound) => (
              <ResultsDrillRow
                key={sound.token}
                label={soundLabel(language, sound.token)}
                detail={`${sound.f}/${sound.n}`}
              />
            ))}
          </div>
        </ResultsSection>
      )}
    </div>
  );
};
