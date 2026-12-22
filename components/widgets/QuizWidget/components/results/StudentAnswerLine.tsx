import React from 'react';
import { useTranslation } from 'react-i18next';
import { useMinuteClock } from '@/hooks/useMinuteClock';
import { MathText } from '@/components/common/MathText';
import { plainPromptText } from '@/utils/promptMath';
import {
  Check,
  CheckCircle2,
  Circle,
  CircleSlash,
  Clock,
  Mic,
  MinusCircle,
  Pencil,
  XCircle,
} from 'lucide-react';
import {
  showsMissedKey,
  type StudentQuestionLine,
} from '@/utils/quizStudentDrilldown';
import { markLabel } from '@/utils/quizStudentReportPrint';
import { formatExportPoints } from '@/utils/assignmentExportShared';
import {
  rubricConverts,
  rubricMaxPoints,
  sumRubricScorePoints,
} from '@/utils/rubricPoints';
import { tourFieldAttr } from '@/config/tourAnchors';
import { placeOrderingAnswer } from '@/utils/quizOrderingPlacement';
import { CategorizeAnswer } from './CategorizeAnswer';
import { AnswerPictureText } from '@/components/quiz/AnswerPictureText';
import type { AnswerPicture } from '@/utils/quizAnswerImages';
import { partGateNote, questionRef } from '@/utils/quizPartGroups';

const NO_PICTURES: ReadonlyMap<string, AnswerPicture> = new Map();
const PICTURE_SIZE = 'min(40px, 10cqmin)';

const SMALL_TEXT = {
  fontSize: 'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
} as const;
const BODY_TEXT = {
  fontSize: 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
} as const;
const SMALL_ICON = {
  width: 'min(12px, 3.8cqmin)',
  height: 'min(12px, 3.8cqmin)',
} as const;

const MARK_STYLE: Record<
  StudentQuestionLine['mark'],
  { icon: typeof CheckCircle2; className: string }
> = {
  correct: { icon: CheckCircle2, className: 'text-emerald-700' },
  partial: { icon: MinusCircle, className: 'text-amber-700' },
  incorrect: { icon: XCircle, className: 'text-brand-red-primary' },
  ungraded: { icon: Clock, className: 'text-amber-700' },
  excused: { icon: CircleSlash, className: 'text-brand-gray-primary' },
  noAnswer: { icon: Circle, className: 'text-brand-gray-primary' },
  notChosen: { icon: CircleSlash, className: 'text-brand-gray-primary' },
  notScored: { icon: Circle, className: 'text-brand-gray-primary' },
};

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({
  label,
  children,
}) => (
  <div
    className="grid"
    style={{
      gridTemplateColumns: 'min(96px, 26cqmin) minmax(0, 1fr)',
      gap: 'min(8px, 2cqmin)',
    }}
  >
    <dt className="font-sans text-brand-gray-primary" style={SMALL_TEXT}>
      {label}
    </dt>
    <dd
      className="font-sans text-brand-gray-darkest whitespace-pre-wrap wrap-break-word min-w-0"
      style={BODY_TEXT}
    >
      {children}
    </dd>
  </div>
);

const OrderingAnswer: React.FC<{
  given: string[];
  expected: string[];
  pictures: ReadonlyMap<string, AnswerPicture>;
}> = ({ given, expected, pictures }) => {
  const { spots, placedAt } = placeOrderingAnswer(expected, given);
  const leftOut = expected.filter(
    (text, i) => text.trim() !== '' && placedAt[i] === null
  );
  return (
    <>
      <ol className="flex flex-col" style={{ gap: 'min(2px, 0.5cqmin)' }}>
        {spots.map((spot, i) => {
          const out = !spot.inOrder;
          return (
            <li
              key={i}
              data-testid={`ordering-spot-${i}`}
              data-in-order={out ? 'false' : 'true'}
              className="flex items-start"
              style={{ gap: 'min(6px, 1.5cqmin)' }}
            >
              <span
                className="font-sans text-brand-gray-primary tabular-nums shrink-0 text-right"
                style={{ ...SMALL_TEXT, minWidth: 'min(16px, 4cqmin)' }}
              >
                {i + 1}.
              </span>
              {out ? (
                <XCircle
                  role="img"
                  aria-label="Out of order"
                  className="shrink-0 text-brand-red-primary"
                  style={{ ...SMALL_ICON, marginTop: 'min(2px, 0.5cqmin)' }}
                />
              ) : (
                <CheckCircle2
                  role="img"
                  aria-label="In order"
                  className="shrink-0 text-emerald-700"
                  style={{ ...SMALL_ICON, marginTop: 'min(2px, 0.5cqmin)' }}
                />
              )}
              <span
                className={`min-w-0 flex-1 wrap-break-word ${out ? 'font-semibold text-brand-red-dark' : ''}`}
              >
                {spot.text ? (
                  <AnswerPictureText
                    text={spot.text}
                    pictures={pictures}
                    showLabel
                    size={PICTURE_SIZE}
                  />
                ) : (
                  <span className="italic font-normal text-brand-gray-primary">
                    Empty
                  </span>
                )}
                {out && spot.correctIndex >= 0 && (
                  <span
                    data-testid={`ordering-spot-${i}-belongs`}
                    className="inline-flex items-center justify-center align-middle rounded-sm border border-brand-gray-light bg-brand-gray-lightest font-semibold text-brand-gray-darkest tabular-nums"
                    style={{
                      ...SMALL_TEXT,
                      minWidth: 'min(18px, 4.5cqmin)',
                      padding: '0 min(4px, 1cqmin)',
                      marginLeft: 'min(6px, 1.5cqmin)',
                      lineHeight: 1.3,
                    }}
                  >
                    <span className="sr-only">Belongs at </span>
                    {spot.correctIndex + 1}
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
      {leftOut.length > 0 && (
        <p className="text-brand-red-dark" style={SMALL_TEXT}>
          <AnswerPictureText
            text={`Left out: ${leftOut.map((t) => t.trim()).join(', ')}`}
            pictures={pictures}
            showLabel
            size={PICTURE_SIZE}
          />
        </p>
      )}
    </>
  );
};

function answerLabel(line: StudentQuestionLine): string {
  if (line.recorded)
    return `${line.recorded === 'audio' ? 'Audio' : 'Video'} recording`;
  return line.answerText;
}

export const StudentAnswerLine: React.FC<{
  line: StudentQuestionLine;
  onOpenGrader?: () => void;
  onCountInstead?: () => void;
  dictated?: boolean;
  translatedKey?: { label: string; text: string };
  onAccept?: () => void;
  accepting?: boolean;
  uploadAction?: React.ReactNode;
  passage?: React.ReactNode;
}> = ({
  line,
  onOpenGrader,
  onCountInstead,
  dictated = false,
  translatedKey,
  onAccept,
  accepting = false,
  uploadAction,
  passage,
}) => {
  const { icon: MarkIcon, className } = MARK_STYLE[line.mark];
  const answer = answerLabel(line);
  const orderSpots =
    line.type === 'Ordering' &&
    line.order &&
    line.order.given.length > 0 &&
    (line.mark === 'correct' ||
      line.mark === 'partial' ||
      line.mark === 'incorrect')
      ? line.order
      : null;
  const sortedCards =
    line.type === 'Categorize' &&
    !!line.answerText &&
    (line.mark === 'correct' ||
      line.mark === 'partial' ||
      line.mark === 'incorrect');
  const grade = line.writtenGrade;
  const comment = grade?.overallComment?.trim();
  const rubricRows =
    line.rubric && grade?.rubricScores?.length
      ? line.rubric.criteria.map((c) => {
          const score = grade.rubricScores?.find((s) => s.criterionId === c.id);
          const level = score
            ? c.levels.find((l) => l.id === score.levelId)
            : undefined;
          return {
            id: c.id,
            name: c.name,
            value: score
              ? `${level ? `${level.label} · ` : ''}${formatExportPoints(score.points)} pt${score.points === 1 ? '' : 's'}`
              : 'Not scored',
          };
        })
      : [];
  if (line.rubric && grade?.rubricScores?.length && rubricConverts(line.rubric))
    rubricRows.push({
      id: 'rubric-score',
      name: 'Rubric score',
      value: `${formatExportPoints(sumRubricScorePoints(grade.rubricScores))} / ${rubricMaxPoints(line.rubric)}`,
    });

  return (
    <li
      className="border-t border-brand-gray-lightest"
      style={{ paddingTop: 'min(8px, 2cqmin)' }}
    >
      {passage}
      <div className="flex items-start" style={{ gap: 'min(8px, 2cqmin)' }}>
        <span
          className="font-sans font-semibold text-brand-blue-primary tabular-nums shrink-0"
          style={BODY_TEXT}
        >
          {questionRef(line.number, line.partLabel)}
        </span>
        <p
          className="font-sans font-medium text-brand-gray-darkest flex-1 min-w-0 wrap-break-word"
          style={BODY_TEXT}
        >
          <MathText text={line.text} format />
        </p>
        {onOpenGrader && (
          <button
            type="button"
            onClick={onOpenGrader}
            aria-label={`Grade ${questionRef(line.number, line.partLabel)}: ${plainPromptText(line.text)}`}
            {...tourFieldAttr(
              'quiz-grading.answer-grade',
              'quiz',
              String(line.number)
            )}
            className="inline-flex items-center shrink-0 rounded-sm font-sans font-semibold text-brand-blue-primary hover:underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-blue-primary"
            style={{ ...SMALL_TEXT, gap: 'min(3px, 0.8cqmin)' }}
          >
            <Pencil aria-hidden style={SMALL_ICON} />
            Grade
          </button>
        )}
        {uploadAction}
        <span
          className={`flex items-center font-sans font-semibold shrink-0 ${className}`}
          style={{ ...SMALL_TEXT, gap: 'min(4px, 1cqmin)' }}
        >
          <MarkIcon aria-hidden style={SMALL_ICON} />
          {markLabel(line)}
        </span>
        {onCountInstead && (
          <button
            type="button"
            onClick={onCountInstead}
            aria-label={`Count ${questionRef(line.number, line.partLabel)} instead`}
            {...tourFieldAttr(
              'quiz-results.count-instead',
              'quiz',
              String(line.number)
            )}
            className="touch-target-expand relative inline-flex items-center shrink-0 rounded-sm font-sans font-semibold text-brand-blue-primary hover:underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-blue-primary"
            style={SMALL_TEXT}
          >
            Count this instead
          </button>
        )}
        {onAccept && (
          <button
            type="button"
            onClick={onAccept}
            disabled={accepting}
            aria-label={`Accept this answer for ${questionRef(line.number, line.partLabel)}`}
            title="Counts this answer as correct for every student."
            {...tourFieldAttr(
              'quiz-results.accept-answer',
              'quiz',
              String(line.number)
            )}
            className="touch-target-expand relative inline-flex items-center shrink-0 rounded-sm font-sans font-semibold text-brand-blue-primary hover:underline disabled:opacity-60 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-blue-primary"
            style={{ ...SMALL_TEXT, gap: 'min(3px, 0.8cqmin)' }}
          >
            <Check aria-hidden style={SMALL_ICON} />
            Accept
          </button>
        )}
        {line.autoPointsEarned !== undefined && (
          <span
            className="font-sans text-brand-gray-dark tabular-nums shrink-0"
            style={SMALL_TEXT}
          >
            <span className="line-through">
              {formatExportPoints(line.autoPointsEarned)}
            </span>{' '}
            Overridden
          </span>
        )}
        {line.mark !== 'excused' && line.mark !== 'notScored' && (
          <span
            className="font-sans text-brand-gray-dark tabular-nums shrink-0 text-right"
            style={{ ...SMALL_TEXT, minWidth: 'min(32px, 9cqmin)' }}
          >
            {formatExportPoints(line.pointsEarned)}/
            {formatExportPoints(line.pointsMax)}
          </span>
        )}
      </div>
      <dl
        className="flex flex-col"
        style={{
          gap: 'min(3px, 0.8cqmin)',
          marginTop: 'min(4px, 1cqmin)',
          paddingLeft: 'min(24px, 6cqmin)',
        }}
      >
        {!line.teacherScored && (
          <Field label="Answer">
            {orderSpots ? (
              <OrderingAnswer
                given={orderSpots.given}
                expected={orderSpots.expected}
                pictures={line.pictures ?? NO_PICTURES}
              />
            ) : sortedCards ? (
              <CategorizeAnswer
                categories={line.categories ?? []}
                pairs={line.pairs ?? []}
                pictures={line.pictures ?? NO_PICTURES}
                iconStyle={SMALL_ICON}
                pictureSize={PICTURE_SIZE}
              />
            ) : answer ? (
              <AnswerPictureText
                text={answer}
                pictures={line.pictures ?? NO_PICTURES}
                showLabel
                size={PICTURE_SIZE}
              />
            ) : (
              <span className="italic text-brand-gray-primary">
                {line.mark === 'notChosen' ? 'Not chosen' : 'No answer'}
              </span>
            )}
            {dictated && !!answer && (
              <span
                className="inline-flex items-center align-middle rounded-sm bg-brand-gray-lightest font-sans font-semibold text-brand-gray-dark"
                style={{
                  ...SMALL_TEXT,
                  gap: 'min(3px, 0.8cqmin)',
                  padding: '0 min(4px, 1cqmin)',
                  marginLeft: 'min(6px, 1.5cqmin)',
                }}
              >
                <Mic aria-hidden style={SMALL_ICON} />
                Dictated
              </span>
            )}
          </Field>
        )}
        {!orderSpots && showsMissedKey(line) && (
          <Field label="Correct answer">
            <AnswerPictureText
              text={line.correctAnswerText ?? ''}
              pictures={line.pictures ?? NO_PICTURES}
              showLabel
              size={PICTURE_SIZE}
            />
          </Field>
        )}
        {!orderSpots && showsMissedKey(line) && translatedKey && (
          <Field label={translatedKey.label}>{translatedKey.text}</Field>
        )}
        {line.partGateClosed && (
          <Field label="Points">{partGateNote(line.partLabel)}</Field>
        )}
        {comment && <Field label="Comment">{comment}</Field>}
        {rubricRows.map((row) => (
          <Field key={row.id} label={row.name}>
            {row.value}
          </Field>
        ))}
      </dl>
    </li>
  );
};

export const StudentStepProgress: React.FC<{
  progress: { furthestStepIdx: number; updatedAt: number | null } | undefined;
  tracked: boolean;
  stepCount: number | null;
  className?: string;
  style?: React.CSSProperties;
}> = ({ progress, tracked, stepCount, className, style }) => {
  const { t } = useTranslation();
  const now = useMinuteClock();

  if (!progress) {
    if (tracked) return null;
    return (
      <p className={className} style={style}>
        {t('glStudentProgress.notTracked')}
      </p>
    );
  }

  const current = progress.furthestStepIdx + 1;
  const slide =
    stepCount && stepCount > 0
      ? t('glStudentProgress.slideOf', {
          current: Math.min(current, stepCount),
          total: stepCount,
        })
      : t('glStudentProgress.slide', { current });

  let active: string | null = null;
  if (progress.updatedAt !== null) {
    const minutes = Math.max(
      0,
      Math.floor((now - progress.updatedAt) / 60_000)
    );
    if (minutes < 1) active = t('glStudentProgress.activeNow');
    else if (minutes < 60)
      active = t('glStudentProgress.activeMinutes', { count: minutes });
    else if (minutes < 60 * 24)
      active = t('glStudentProgress.activeHours', {
        count: Math.floor(minutes / 60),
      });
    else
      active = t('glStudentProgress.activeDays', {
        count: Math.floor(minutes / (60 * 24)),
      });
  }

  return (
    <p className={className} style={style}>
      {active ? `${slide} · ${active}` : slide}
    </p>
  );
};
