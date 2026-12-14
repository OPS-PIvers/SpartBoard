import React, { useState, type ReactNode } from 'react';
import { Spinner } from '@/components/common/Spinner';
import { BarChart3 } from 'lucide-react';
import { ResultsSheetButton } from '@/components/widgets/QuizWidget/components/results/ResultsSheetButton';
import type { ResultsSheetExport } from '@/hooks/useResultsSheetExport';
import { StudentNamesList } from '@/components/widgets/QuizWidget/components/monitor/StudentNamesList';
import { MonitorHeader } from '@/components/widgets/QuizWidget/components/monitor/MonitorHeader';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import type { GuidedLearningPublicStep } from '@/types';
import {
  StatusBuckets,
  type BucketKey,
} from '@/components/widgets/QuizWidget/components/monitor/StatusBuckets';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { RosterRow } from '@/components/widgets/QuizWidget/components/monitor/RosterParts';
import {
  ItemDetailView,
  ItemResultsList,
} from '@/components/widgets/QuizWidget/components/monitor/QuestionResults';
import {
  ResultsSummaryCard,
  ScoreDistributionBars,
} from '@/components/widgets/QuizWidget/components/results/ResultsHome';
import type { DistributionBarRow } from '@/components/common/AnswerDistributionBars';

export interface GlMonitorRow {
  key: string;
  name: string;
  bucket: BucketKey;
}

export interface GlQuestionStat {
  step: Pick<GuidedLearningPublicStep, 'id' | 'question'>;
  correct: number;
  total: number;
  pct: number | null;
  /** Answer bars for the question's detail screen. */
  rows: DistributionBarRow[];
}

/** Whole-number percents of finished students, for the Class average card. */
export interface GlScoreSummary {
  scores: number[];
  total: number;
}

export type GlMonitorStatus = 'live' | 'paused' | 'waiting' | 'ended';

interface Props<R extends GlMonitorRow> {
  title: string;
  status: GlMonitorStatus;
  onBack: () => void;
  loading: boolean;
  /** Rows for the picked class, already bucketed. */
  rows: R[];
  /** Class picker and per-class Start/Pause, when there is more than one class. */
  classControls?: ReactNode;
  /** Rows under the header, e.g. who launched the session. */
  banner?: ReactNode;
  renderDetail: (row: R) => ReactNode;
  renderActions: (row: R, rowIndex: number) => ReactNode;
  questionStats: GlQuestionStat[];
  summary: GlScoreSummary;
  /** Slide engagement, shown on the Question results screen. */
  engagement?: ReactNode;
  sheet: ResultsSheetExport;
  exportDisabled: boolean;
}

const icon = { width: 'min(14px, 4.5cqmin)', height: 'min(14px, 4.5cqmin)' };
const footerButton =
  'inline-flex items-center whitespace-nowrap bg-white border border-brand-gray-lighter text-brand-gray-dark hover:border-brand-blue-light font-sans font-semibold rounded-md transition-colors disabled:opacity-50';
const footerButtonStyle = {
  gap: 'min(6px, 1.5cqmin)',
  padding: 'min(8px, 2cqmin) min(14px, 3cqmin)',
  fontSize: 'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
};

/** Guided Learning assignment monitor in the Quiz monitor's self-paced layout. */
export const GuidedLearningMonitor = <R extends GlMonitorRow>({
  title,
  status,
  onBack,
  loading,
  rows,
  classControls,
  banner,
  renderDetail,
  renderActions,
  questionStats,
  summary,
  engagement,
  sheet,
  exportDisabled,
}: Props<R>): React.ReactElement => {
  const [screen, setScreen] = useState<'home' | 'questions'>('home');
  const [openQuestion, setOpenQuestion] = useState<number | null>(null);
  const detailStat =
    screen === 'questions' && openQuestion !== null
      ? (questionStats[openQuestion] ?? null)
      : null;
  const average =
    summary.scores.length > 0
      ? Math.round(
          summary.scores.reduce((a, b) => a + b, 0) / summary.scores.length
        )
      : null;
  const [openBucket, setOpenBucket] = useState<BucketKey | null>(null);
  const onHome = screen === 'home';
  const counts = { notStarted: 0, inProgress: 0, done: 0 };
  for (const r of rows) counts[r.bucket]++;
  const bucketRows = openBucket
    ? rows
        .filter((r) => r.bucket === openBucket)
        .sort((a, b) =>
          a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
        )
    : [];

  return (
    <div className="h-full w-full flex flex-col bg-white text-brand-gray-dark">
      <MonitorHeader
        title={onHome ? title : 'Question results'}
        status={
          status === 'live' ? 'live' : status === 'ended' ? 'ended' : 'paused'
        }
        label={status === 'waiting' ? 'Not started' : undefined}
        accent={LIBRARY_HEADER_ACCENTS['guided-learning']}
        onBack={() =>
          onHome
            ? onBack()
            : detailStat
              ? setOpenQuestion(null)
              : setScreen('home')
        }
        backAnchor={tourAttr('gl-results.back')}
      />
      {banner}

      {loading ? (
        <div className="flex-1 flex items-center justify-center">
          <Spinner
            className="text-brand-gray-primary"
            style={{ width: 'min(24px, 6cqmin)', height: 'min(24px, 6cqmin)' }}
          />
        </div>
      ) : (
        <div
          className="flex-1 overflow-y-auto"
          style={{ padding: 'min(12px, 3cqmin)' }}
        >
          {onHome ? (
            <div
              className="flex flex-col"
              style={{ gap: 'min(10px, 2.5cqmin)' }}
            >
              {classControls}
              <StatusBuckets
                counts={counts}
                handCount={0}
                idleCount={0}
                openBucket={openBucket}
                onToggle={(key) =>
                  setOpenBucket((cur) => (cur === key ? null : key))
                }
                anchor={(key) =>
                  tourFieldAttr(
                    'gl-results.status-bucket',
                    'guided-learning',
                    key
                  )
                }
              />
              {openBucket && (
                <div
                  className="flex flex-col animate-in fade-in slide-in-from-top-1 duration-200"
                  style={{ gap: 'min(6px, 1.5cqmin)' }}
                >
                  {bucketRows.length === 0 && (
                    <p
                      className="text-brand-gray-primary text-center"
                      style={{
                        fontSize:
                          'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
                        padding: 'min(8px, 2cqmin)',
                      }}
                    >
                      No students here yet.
                    </p>
                  )}
                  {bucketRows.map((row, rowIndex) => (
                    <RosterRow
                      key={row.key}
                      name={row.name}
                      detail={renderDetail(row)}
                    >
                      {renderActions(row, rowIndex)}
                    </RosterRow>
                  ))}
                </div>
              )}
              {!openBucket && <StudentNamesList rows={rows} />}
            </div>
          ) : detailStat ? (
            <ItemDetailView
              heading={`Question ${(openQuestion ?? 0) + 1}`}
              text={detailStat.step.question?.text ?? ''}
              totalAnswered={detailStat.total}
              rows={detailStat.rows}
              live={false}
            />
          ) : (
            <div className="flex flex-col" style={{ gap: 'min(12px, 3cqmin)' }}>
              {questionStats.length === 0 && (
                <p
                  className="text-brand-gray-primary text-center"
                  style={{
                    fontSize:
                      'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
                    padding: 'min(8px, 2cqmin)',
                  }}
                >
                  This set has no questions.
                </p>
              )}
              {questionStats.length > 0 && (
                <>
                  <ResultsSummaryCard
                    label="Class average"
                    value={average !== null ? `${average}%` : '—'}
                    detail={`${summary.scores.length} of ${summary.total} students finished`}
                  />
                  <ScoreDistributionBars scores={summary.scores} />
                  <ItemResultsList
                    items={questionStats.map(
                      ({ step, correct, total, pct }, i) => ({
                        id: step.id,
                        label: `Q${i + 1}`,
                        text: step.question?.text ?? '',
                        answered: total,
                        detail:
                          pct !== null
                            ? `${pct}% · ${correct} of ${total} correct`
                            : undefined,
                      })
                    )}
                    onOpen={setOpenQuestion}
                    wrapText
                    anchor={(id) =>
                      tourFieldAttr(
                        'gl-results.question-result',
                        'guided-learning',
                        id
                      )
                    }
                  />
                </>
              )}
              {engagement}
            </div>
          )}
        </div>
      )}

      {onHome && (
        <div
          className="flex flex-wrap items-center justify-end border-t border-brand-gray-lightest shrink-0"
          style={{
            gap: 'min(8px, 2cqmin)',
            padding: 'min(10px, 2.5cqmin) min(12px, 3cqmin)',
          }}
        >
          <button
            type="button"
            onClick={() => {
              setOpenQuestion(null);
              setScreen('questions');
            }}
            {...tourAttr('gl-results.question-results')}
            className={footerButton}
            style={footerButtonStyle}
          >
            <BarChart3
              className="text-brand-blue-primary"
              style={icon}
              aria-hidden
            />
            Question results
          </button>
          <ResultsSheetButton
            sheet={sheet}
            disabled={exportDisabled}
            exportAnchor={tourAttr('gl-results.export')}
            openAnchor={tourAttr('gl-results.open-sheet')}
            className={footerButton}
            style={footerButtonStyle}
            iconStyle={icon}
            iconClassName="text-brand-blue-primary"
          />
        </div>
      )}
    </div>
  );
};
