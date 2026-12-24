import { plainPromptText } from '@/utils/promptMath';
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Layers,
  Video,
} from 'lucide-react';
import {
  type Plc,
  type PlcAggregateScoreBand,
  type PlcAggregateTargetRow,
  type PlcAssessmentAggregate,
} from '@/types';
import {
  usePlcAggregatesData,
  usePlcAssessmentsData,
  usePlcMembers,
} from '@/context/usePlcContext';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { buildPlcPath, spaNavigate } from '@/utils/plcPath';
import { PLC_VIDEO_RESULTS_FEATURE } from '@/utils/plcVideoResults';
import { usePlcVideoActivities } from '@/hooks/usePlcVideoActivities';
import { PlcNormingSection } from '@/components/plc/norming/PlcNormingSection';
import { PlcCommentsThread } from '@/components/plc/comments/PlcCommentsThread';
import { TargetChips } from '@/components/quiz/targets/TargetChips';
import { usePlcLearningTargets } from '@/hooks/useLearningTargets';
import { DEFAULT_MASTERY_CUTOFFS } from '@/utils/learningTargets';
import { masteryBandFor, type MasteryBand } from '@/utils/quizTargetStats';
import {
  SCORE_DISTRIBUTION_BANDS,
  scoreColorClasses,
} from '@/utils/scoreColor';
import {
  aggregateStatus,
  earliestBySyncGroup,
  firstNonEmpty,
  formatShortDate,
  hasTeamAverage,
  isQuestionScored,
  sortQuestions,
  type PlcQuestionSort,
  teacherPoolSize,
} from './assessmentListSelectors';
import { AssessmentStatusBadge } from './PlcAssessmentList';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { StatusBadge } from '@/components/common/StatusBadge';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Spinner } from '@/components/common/Spinner';

interface PlcAssessmentDetailProps {
  plc: Plc;
  assessmentId: string;
}

type PerQuestion = PlcAssessmentAggregate['perQuestion'][number];

const MASTERY_BAR_CLASS: Record<MasteryBand, string> = {
  proficient: 'bg-emerald-500',
  approaching: 'bg-amber-400',
  beginning: 'bg-brand-red-light',
};

function scoreToneClass(percent: number): string {
  return scoreColorClasses(percent).text;
}

const QuestionRow: React.FC<{
  question: PerQuestion;
  index: number;
  card?: boolean;
}> = ({ question, index, card = false }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const scored = isQuestionScored(question);
  const percent = Math.min(100, Math.max(0, question.correctPercent));
  const byPoints = scored && question.scoring === 'points';
  const distribution = question.choiceDistribution ?? [];
  const canExpand = distribution.length > 0;
  const answered = question.answered ?? 0;

  return (
    <li
      data-testid="question-row"
      className="bg-white border border-slate-200 rounded-xl"
    >
      <button
        {...tourFieldAttr('plc-assessments.detail-expand', 'plc', 'summary')}
        type="button"
        onClick={canExpand ? () => setOpen((v) => !v) : undefined}
        aria-expanded={canExpand ? open : undefined}
        className={`w-full text-left px-4 py-3 rounded-xl focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/40 ${canExpand ? 'cursor-pointer hover:bg-slate-50' : 'cursor-default'}`}
      >
        <div className="flex items-center justify-between gap-3">
          <span className="text-sm text-slate-800 truncate">
            <span className="text-slate-400 mr-2">{index + 1}.</span>
            {plainPromptText(question.text) ||
              (card
                ? t('plcDashboard.assessmentDetail.untitledCard', {
                    defaultValue: 'Untitled card',
                  })
                : t('plcDashboard.assessmentDetail.untitledQuestion', {
                    defaultValue: 'Untitled question',
                  }))}
          </span>
          <span className="flex items-center gap-2 shrink-0">
            {scored ? (
              <span className={`text-sm font-bold ${scoreToneClass(percent)}`}>
                {byPoints
                  ? t('plcDashboard.assessmentDetail.averagePointsPercent', {
                      defaultValue: '{{percent}}% of points',
                      percent,
                    })
                  : t('plcDashboard.assessmentDetail.correctPercent', {
                      defaultValue: '{{percent}}% correct',
                      percent,
                    })}
              </span>
            ) : (
              <span className="text-xs font-semibold text-slate-500">
                {t('plcDashboard.assessmentDetail.notScored', {
                  defaultValue: 'Not scored',
                })}
              </span>
            )}
            {canExpand && (
              <ChevronDown
                className={`w-4 h-4 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            )}
          </span>
        </div>
        <div className="mt-2 h-2 bg-slate-100 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full ${scored ? scoreColorClasses(percent).bar : 'bg-slate-300'}`}
            style={{ width: `${scored ? percent : 0}%` }}
          />
        </div>
        <div className="mt-1.5 text-xs text-slate-500">
          {card
            ? t('plcDashboard.assessmentDetail.cardAnswered', {
                defaultValue: '{{count}} answered',
                count: answered,
              })
            : t('plcDashboard.assessmentDetail.gradedOfAnswered', {
                defaultValue:
                  '{{served}} served · {{graded}} graded · {{answered}} answered',
                served: question.servedCount ?? answered,
                graded: question.graded ?? 0,
                answered,
              })}
        </div>
      </button>

      {open && canExpand && (
        <div
          data-testid="choice-distribution"
          className="border-t border-slate-100 px-4 py-3"
        >
          <SectionLabel as="h4" tracking="wider" space="md">
            {t('plcDashboard.assessmentDetail.choiceDistribution', {
              defaultValue: 'Answer distribution',
            })}
          </SectionLabel>
          <ul className="space-y-1.5">
            {distribution.map((choice) => {
              const pct =
                answered > 0 ? Math.round((choice.count / answered) * 100) : 0;
              return (
                <li
                  key={choice.label}
                  className={`flex items-center gap-3 px-3 py-1.5 rounded-lg ${
                    choice.isCorrect
                      ? 'bg-emerald-50 border border-emerald-200'
                      : 'bg-slate-50'
                  }`}
                >
                  <span
                    className={`flex-1 min-w-0 text-sm truncate ${choice.isCorrect ? 'font-bold text-emerald-800' : 'text-slate-700'}`}
                  >
                    {choice.label}
                  </span>
                  <span className="text-xs text-slate-500 shrink-0">
                    {t('plcDashboard.assessmentDetail.choiceCount', {
                      defaultValue: '{{count}} · {{percent}}%',
                      count: choice.count,
                      percent: pct,
                    })}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </li>
  );
};

const TargetAggregateRow: React.FC<{
  row: PlcAggregateTargetRow;
  questionsById: Map<string, PerQuestion>;
  cutoffs: { proficient: number; approaching: number };
}> = ({ row, questionsById, cutoffs }) => {
  const [open, setOpen] = useState(false);
  const questions = row.questionIds
    .map((id) => questionsById.get(id))
    .filter((question): question is PerQuestion => question !== undefined);
  const band = masteryBandFor(row.correctPercent, cutoffs) ?? 'beginning';
  return (
    <li className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <button
        {...tourFieldAttr('plc-assessments.detail-expand', 'plc', 'section')}
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={`${open ? 'Collapse' : 'Expand'} ${row.code ?? row.label}`}
        className="flex w-full items-center gap-2 px-4 py-3 text-left hover:bg-slate-50 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/40"
      >
        {open ? (
          <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" />
        ) : (
          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
        )}
        <span className="min-w-0 flex-1">
          <TargetChips
            targets={[
              {
                id: row.targetId,
                kind: row.kind,
                ...(row.code ? { code: row.code } : {}),
                label: row.label,
              },
            ]}
            compact
          />
          <span className="mt-1 block text-xxs text-slate-500">
            {row.attempted} scored · {row.questionIds.length} question
            {row.questionIds.length === 1 ? '' : 's'}
          </span>
        </span>
        {row.lowSample && (
          <StatusBadge
            tone="warn"
            uppercase={false}
            className="shrink-0"
            title="Fewer than 5 scored student-question pairs"
          >
            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
            Low sample
          </StatusBadge>
        )}
        <span className="w-10 shrink-0 text-right text-sm font-bold tabular-nums text-slate-700">
          {row.correctPercent}%
        </span>
        <span className="h-2 w-20 shrink-0 overflow-hidden rounded-full bg-slate-100">
          <span
            className={`block h-full rounded-full ${MASTERY_BAR_CLASS[band]}`}
            style={{
              width: `${Math.min(100, Math.max(0, row.correctPercent))}%`,
            }}
          />
        </span>
      </button>
      {open && (
        <ul className="divide-y divide-slate-100 border-t border-slate-100 bg-slate-50/70">
          {questions.map((question) => (
            <li
              key={question.questionId}
              className="flex items-center gap-3 px-4 py-2 pl-10 text-xs text-slate-600"
            >
              <span className="min-w-0 flex-1 truncate">
                {plainPromptText(question.text) || 'Untitled question'}
              </span>
              <span className="shrink-0 tabular-nums text-slate-500">
                {question.servedCount ?? question.answered ?? 0} served
              </span>
              <span className="w-10 shrink-0 text-right font-bold tabular-nums text-slate-700">
                {question.graded ? `${question.correctPercent}%` : '—'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
};

const QUESTION_SORTS: ReadonlyArray<[PlcQuestionSort, string, string]> = [
  ['order', 'sortQuizOrder', 'Assessment order'],
  ['missed', 'sortMostMissed', 'Most missed'],
];
const CARD_SORTS: ReadonlyArray<[PlcQuestionSort, string, string]> = [
  ['order', 'sortCardOrder', 'Card order'],
  ['missed', 'sortMostMissed', 'Most missed'],
];

const ScoreDistributionChart: React.FC<{ bands: PlcAggregateScoreBand[] }> = ({
  bands,
}) => {
  const { t } = useTranslation();
  const total = bands.reduce((sum, b) => sum + b.count, 0);
  return (
    <ul data-testid="score-distribution" className="flex flex-col gap-2.5">
      {SCORE_DISTRIBUTION_BANDS.map((band) => {
        const count = bands.find((b) => b.min === band.min)?.count ?? 0;
        const pct = total > 0 ? Math.round((count / total) * 100) : 0;
        return (
          <li
            key={band.label}
            data-testid="score-band"
            className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-3"
          >
            <span className="text-sm font-semibold tabular-nums text-slate-700">
              {band.label}
            </span>
            <span className="h-3.5 overflow-hidden rounded-full bg-slate-100">
              <span
                className={`block h-full rounded-full ${band.color}`}
                style={{ width: `${pct}%` }}
              />
            </span>
            <span className="w-28 text-right text-xs tabular-nums text-slate-600">
              {t('plcDashboard.assessmentDetail.bandCount', {
                defaultValue: '{{count}} students · {{percent}}%',
                count,
                percent: pct,
              })}
            </span>
          </li>
        );
      })}
    </ul>
  );
};

export const PlcAssessmentDetail: React.FC<PlcAssessmentDetailProps> = ({
  plc,
  assessmentId,
}) => {
  const { t, i18n } = useTranslation();
  const { user, canAccessFeature } = useAuth();
  const { videoActivities } = usePlcVideoActivities(
    canAccessFeature(PLC_VIDEO_RESULTS_FEATURE) ? plc.id : null
  );
  const { addToast } = useDashboard();
  const { data: assessments, loading: assessmentsLoading } =
    usePlcAssessmentsData({ flashcards: true });
  const { data: aggregates, loading: aggregatesLoading } = usePlcAggregatesData(
    { flashcards: true }
  );
  const members = usePlcMembers();
  const memberUids = useMemo(
    () => new Set(members.map((m) => m.uid)),
    [members]
  );
  const { list: learningTargetList } = usePlcLearningTargets(plc.id);

  const assessment = useMemo(
    () =>
      assessments.find((a) => a.id === assessmentId && a.deletedAt == null) ??
      null,
    [assessments, assessmentId]
  );
  const aggregate = useMemo(
    () => aggregates.find((a) => a.assessmentId === assessmentId) ?? null,
    [aggregates, assessmentId]
  );
  const [questionSort, setQuestionSort] = useState<PlcQuestionSort>('order');
  const questions = useMemo(
    () => sortQuestions(aggregate?.perQuestion ?? [], questionSort),
    [aggregate, questionSort]
  );
  const questionsById = useMemo(
    () =>
      new Map(
        (aggregate?.perQuestion ?? []).map((question) => [
          question.questionId,
          question,
        ])
      ),
    [aggregate]
  );
  const standards = aggregate?.perStandard ?? [];
  const targets = (aggregate?.perTarget ?? []).filter(
    (row) => row.kind !== 'standard'
  );
  const masteryCutoffs =
    learningTargetList?.masteryCutoffs ?? DEFAULT_MASTERY_CUTOFFS;
  const dokRows = aggregate?.perDok ?? [];
  const [groupByDok, setGroupByDok] = useState(false);
  const dokView = dokRows.length > 0 && (groupByDok || targets.length === 0);

  const goBack = () => spaNavigate(buildPlcPath(plc.id, 'assessments'));
  const backButton = (
    <button
      {...tourAttr('plc-assessments.detail-back')}
      type="button"
      onClick={goBack}
      className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-brand-blue-primary hover:text-brand-blue-dark transition-colors"
    >
      <ArrowLeft className="w-4 h-4" aria-hidden="true" />
      {t('plcDashboard.assessmentDetail.back', {
        defaultValue: 'All assessments',
      })}
    </button>
  );

  if (!assessment && !aggregate) {
    if (assessmentsLoading || aggregatesLoading) {
      return (
        <div className="flex items-center justify-center py-12 text-slate-400">
          <Spinner size="ml" />
        </div>
      );
    }
    return (
      <div className="flex flex-col gap-4">
        {backButton}
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center">
          <ClipboardList
            className="w-10 h-10 text-slate-300 mx-auto mb-3"
            aria-hidden="true"
          />
          <p className="text-base font-bold text-slate-700">
            {t('plcDashboard.assessmentDetail.notFoundTitle', {
              defaultValue: 'Assessment not found',
            })}
          </p>
          <p className="text-sm text-slate-500 mt-1">
            {t('plcDashboard.assessmentDetail.groupNotFoundSubtitle', {
              defaultValue: 'It may have been removed from this team.',
            })}
          </p>
        </div>
      </div>
    );
  }

  const videoTitle =
    assessment?.kind === 'video-activity'
      ? earliestBySyncGroup(videoActivities).get(assessment.syncGroupId)?.title
      : undefined;
  const title =
    firstNonEmpty([assessment?.title, aggregate?.title, videoTitle]) ??
    t('plcDashboard.assessmentDetail.untitled', {
      defaultValue: 'Untitled assessment',
    });
  const kind = assessment?.kind ?? aggregate?.kind ?? 'quiz';
  const isCards = kind === 'flashcard-check';
  const KindIcon =
    kind === 'video-activity' ? Video : isCards ? Layers : BookOpen;
  const status = aggregateStatus(aggregate);
  const scored = hasTeamAverage(aggregate);
  const teacherCount = aggregate?.teacherCount ?? 0;
  const studentCount = aggregate?.studentCount ?? 0;
  const ranAt = aggregate && aggregate.ranAt > 0 ? aggregate.ranAt : null;
  const teamAverage = Math.min(
    100,
    Math.max(0, aggregate?.teamAveragePercent ?? 0)
  );
  const scoreBands = aggregate?.scoreDistribution;

  return (
    <div className="flex flex-col gap-5">
      {backButton}

      {/* Header */}
      <header className="bg-white border border-slate-200 rounded-2xl p-5">
        <div className="flex items-start gap-3">
          <span className="flex items-center justify-center w-10 h-10 rounded-xl bg-brand-blue-primary/10 shrink-0">
            <KindIcon
              className="w-5 h-5 text-brand-blue-primary"
              aria-hidden="true"
            />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-xl font-extrabold text-slate-800 truncate">
                {title}
              </h2>
              <AssessmentStatusBadge status={status} />
            </div>
            {assessment?.unitLabel && (
              <p className="text-xs text-slate-500 mt-0.5">
                {assessment.unitLabel}
              </p>
            )}
          </div>
        </div>

        <dl className="mt-4 grid grid-cols-3 gap-3">
          <div className="bg-slate-50 rounded-xl px-3 py-2.5">
            <SectionLabel
              as="dt"
              tracking="wider"
              space="none"
              title={t('plcDashboard.assessmentDetail.studentsHint', {
                defaultValue:
                  'Students are counted per teacher, so a student in two teachers’ classes counts twice.',
              })}
            >
              {t('plcDashboard.assessmentDetail.students', {
                defaultValue: 'Students counted',
              })}
            </SectionLabel>
            <dd className="text-2xl font-extrabold text-slate-800 mt-0.5">
              {studentCount}
            </dd>
          </div>
          <div className="bg-slate-50 rounded-xl px-3 py-2.5">
            <SectionLabel as="dt" tracking="wider" space="none">
              {t('plcDashboard.assessmentDetail.teachers', {
                defaultValue: 'Teachers',
              })}
            </SectionLabel>
            <dd className="text-2xl font-extrabold text-slate-800 mt-0.5">
              {t('plcDashboard.assessmentDetail.teachersOf', {
                defaultValue: '{{count}} of {{total}}',
                count: teacherCount,
                total: teacherPoolSize([...memberUids], aggregate),
              })}
            </dd>
          </div>
          <div className="bg-slate-50 rounded-xl px-3 py-2.5">
            <SectionLabel as="dt" tracking="wider" space="none">
              {t('plcDashboard.assessmentDetail.lastComputed', {
                defaultValue: 'Last updated',
              })}
            </SectionLabel>
            <dd className="text-base font-bold text-slate-800 mt-1">
              {ranAt
                ? formatShortDate(ranAt, i18n.language)
                : t('plcDashboard.assessmentDetail.neverComputed', {
                    defaultValue: 'Not yet',
                  })}
            </dd>
          </div>
        </dl>

        {aggregate?.alignmentWarning && (
          <div
            role="note"
            className="mt-3 flex items-start gap-2 px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs"
          >
            <AlertTriangle
              className="w-4 h-4 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <span>{aggregate.alignmentWarning}</span>
          </div>
        )}
      </header>

      <section
        data-testid="results-summary"
        aria-labelledby="plc-results-summary-heading"
        className="bg-white border border-slate-200 rounded-2xl p-5"
      >
        <SectionLabel
          as="h3"
          size="xs"
          space="xl"
          id="plc-results-summary-heading"
        >
          {t('plcDashboard.assessmentDetail.summaryHeading', {
            defaultValue: 'How the team did',
          })}
        </SectionLabel>
        <div className="grid gap-6 md:grid-cols-[11rem_1fr] md:items-center">
          <div>
            <SectionLabel as="p" tracking="wider" space="none">
              {t('plcDashboard.assessmentDetail.teamAverage', {
                defaultValue: 'Team average',
              })}
            </SectionLabel>
            <p
              data-testid="team-average"
              className={`font-extrabold tabular-nums mt-1 ${scored ? `text-5xl ${scoreToneClass(teamAverage)}` : 'text-base text-slate-500'}`}
            >
              {scored
                ? `${teamAverage}%`
                : t('plcDashboard.assessmentDetail.notScoredYet', {
                    defaultValue: 'Not scored yet',
                  })}
            </p>
            {scored && (
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full ${scoreColorClasses(teamAverage).bar}`}
                  style={{ width: `${teamAverage}%` }}
                />
              </div>
            )}
            {scored && typeof aggregate?.scoredStudentCount === 'number' && (
              <p className="mt-2 text-xs text-slate-500">
                {t('plcDashboard.assessmentDetail.scoredStudents', {
                  defaultValue: '{{count}} students scored',
                  count: aggregate.scoredStudentCount,
                })}
              </p>
            )}
          </div>
          <div>
            <SectionLabel
              as="h4"
              tracking="wider"
              space="none"
              className="mb-2.5"
            >
              {t('plcDashboard.assessmentDetail.scoreDistribution', {
                defaultValue: 'Score distribution',
              })}
            </SectionLabel>
            {scored && scoreBands ? (
              <ScoreDistributionChart bands={scoreBands} />
            ) : (
              <p className="text-sm text-slate-500">
                {scored
                  ? t('plcDashboard.assessmentDetail.distributionPending', {
                      defaultValue: 'Chart updates in a few minutes.',
                    })
                  : isCards
                    ? t(
                        'plcDashboard.assessmentDetail.distributionEmptyCards',
                        {
                          defaultValue:
                            'The chart fills in as students finish a check. Mastery checks count who finished, with no score.',
                        }
                      )
                    : t('plcDashboard.assessmentDetail.distributionEmpty', {
                        defaultValue:
                          'The chart fills in once teachers publish scores.',
                      })}
              </p>
            )}
          </div>
        </div>
      </section>

      {(standards.length > 0 || targets.length > 0 || dokRows.length > 0) && (
        <section data-testid="target-mastery">
          <SectionLabel as="h3" size="xs" space="md">
            {t('plcDashboard.assessmentDetail.targetMasteryHeading', {
              defaultValue: 'Learning target mastery',
            })}
          </SectionLabel>
          {dokRows.length > 0 && targets.length > 0 && (
            <div
              role="group"
              aria-label={t('plcDashboard.assessmentDetail.groupBy', {
                defaultValue: 'Group by',
              })}
              className="mb-3 inline-flex overflow-hidden rounded-md border border-slate-200 bg-white"
              {...tourAttr('plc-assessments.detail-group-by')}
            >
              {[false, true].map((byDok) => (
                // no-tour-anchor: the Group by switch around these buttons carries the anchor
                <button
                  key={String(byDok)}
                  type="button"
                  aria-pressed={groupByDok === byDok}
                  onClick={() => setGroupByDok(byDok)}
                  className={`px-2.5 py-1 text-xs font-bold ${
                    groupByDok === byDok
                      ? 'bg-brand-blue-primary text-white'
                      : 'text-brand-blue-primary hover:bg-slate-50'
                  }`}
                >
                  {byDok
                    ? t('quizDok.dok', 'DOK')
                    : t('quizDok.target', 'Target')}
                </button>
              ))}
            </div>
          )}
          {!dokView && standards.length > 0 && (
            <div className="mb-4">
              <SectionLabel as="h4" tracking="wider" space="md">
                {t('plcDashboard.assessmentDetail.standardsHeading', {
                  defaultValue: 'Standards',
                })}
              </SectionLabel>
              <ul className="space-y-2">
                {standards.map((row) => (
                  <TargetAggregateRow
                    key={row.targetId}
                    row={row}
                    questionsById={questionsById}
                    cutoffs={masteryCutoffs}
                  />
                ))}
              </ul>
            </div>
          )}
          {(dokView || targets.length > 0) && (
            <div>
              <SectionLabel as="h4" tracking="wider" space="md">
                {dokView
                  ? t('plcDashboard.assessmentDetail.dokHeading', {
                      defaultValue: 'DOK levels',
                    })
                  : t('plcDashboard.assessmentDetail.targetsHeading', {
                      defaultValue: 'Targets',
                    })}
              </SectionLabel>
              <ul className="space-y-2">
                {(dokView ? dokRows : targets).map((row) => (
                  <TargetAggregateRow
                    key={row.targetId}
                    row={row}
                    questionsById={questionsById}
                    cutoffs={masteryCutoffs}
                  />
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* Per-question % correct */}
      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <SectionLabel as="h3" size="xs" space="none">
            {isCards
              ? t('plcDashboard.assessmentDetail.cardsHeading', {
                  defaultValue: 'Cards',
                })
              : t('plcDashboard.assessmentDetail.questionsHeading', {
                  defaultValue: 'Questions',
                })}
          </SectionLabel>
          {questions.length > 1 && (
            <div
              role="group"
              aria-label={
                isCards
                  ? t('plcDashboard.assessmentDetail.sortCards', {
                      defaultValue: 'Sort cards',
                    })
                  : t('plcDashboard.assessmentDetail.sortQuestions', {
                      defaultValue: 'Sort questions',
                    })
              }
              className="flex flex-wrap gap-1"
            >
              {(isCards ? CARD_SORTS : QUESTION_SORTS).map(
                ([value, key, label]) => {
                  const on = questionSort === value;
                  return (
                    <button
                      {...tourFieldAttr(
                        'plc-assessments.detail-sort',
                        'plc',
                        value
                      )}
                      key={value}
                      type="button"
                      onClick={() => setQuestionSort(value)}
                      aria-pressed={on}
                      className={`rounded-full border px-3 py-0.5 text-xs transition-colors focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/40 ${
                        on
                          ? 'bg-brand-blue-lighter border-brand-blue-primary text-brand-blue-dark'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {t(`plcDashboard.assessmentDetail.${key}`, {
                        defaultValue: label,
                      })}
                    </button>
                  );
                }
              )}
            </div>
          )}
        </div>
        {questions.length === 0 ? (
          <p className="text-sm text-slate-500 bg-white border border-slate-200 rounded-2xl px-4 py-6 text-center">
            {questionsById.size > 0
              ? t('plcDashboard.assessmentDetail.tooFewStudents', {
                  defaultValue:
                    'Results for each question show after 5 students submit.',
                })
              : t('plcDashboard.assessmentDetail.noQuestions', {
                  defaultValue: 'No results yet.',
                })}
          </p>
        ) : (
          <ul className="space-y-2">
            {questions.map(({ question, index }) => (
              <QuestionRow
                key={question.questionId}
                question={question}
                index={index}
                card={isCards}
              />
            ))}
          </ul>
        )}
      </section>

      {kind === 'quiz' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5">
          <PlcNormingSection
            plcId={plc.id}
            assessmentId={assessmentId}
            currentUid={user?.uid}
            labels={plc.normingLevelLabels}
            onError={(message) => addToast(message, 'error')}
          />
        </div>
      )}

      {/* Scoped comments, keyed to the canonical assessment id. */}
      <div className="border-t border-slate-200 pt-4">
        <PlcCommentsThread
          plcId={plc.id}
          targetType="dataCard"
          targetId={`assessment:${assessmentId}`}
          targetLabel={title}
        />
      </div>
    </div>
  );
};
