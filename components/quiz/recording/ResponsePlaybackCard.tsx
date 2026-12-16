/**
 * The student's own recorded answer on the published-results screen (Brief
 * 3.6). Renders only when the teacher has published; the bytes are fetched
 * lazily on the student's first press, through the server-verified playback
 * callable — the Drive file is the teacher's and is never public.
 *
 * A take that is still archiving, failed, or compliance-deleted renders an
 * honest state instead of a player that would never load.
 */
import { Button } from '@/components/common/Button';
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertTriangle, Hourglass, Loader2, Play } from 'lucide-react';
import type {
  ArtifactArchiveEntry,
  QuizResponseAnswer,
  WhiteboardStartingPage,
  WrittenAnswerAnnotation,
} from '@/types';
import { formatTimecode } from '@/utils/mediaGrading';
import {
  resolveArtifactPlaybackState,
  selectPlaybackTake,
  selectWhiteboardTake,
} from '@/utils/responseArtifacts';
import {
  useQuizArtifactPlayback,
  type FetchPlayback,
  type PlaybackUnavailableReason,
} from '@/hooks/useQuizArtifactPlayback';
import { TakeReviewPlayer } from './TakeReviewPlayer';
import { WhiteboardPlaybackCard } from './WhiteboardPlaybackCard';
import { RubricStrandPills } from '@/components/widgets/QuizWidget/components/RubricStrandChips';
import { CommentBankPills } from '@/components/widgets/QuizWidget/components/CommentBankControls';
import { tourAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';

export interface ResponsePlaybackCardProps {
  sessionId: string;
  responseKey: string;
  questionId: string;
  answers: readonly QuizResponseAnswer[];
  artifactArchive: Record<string, ArtifactArchiveEntry> | undefined;
  /** Which take the teacher graded, when they pinned one. */
  gradedTakeIndex?: number;
  /** Teacher timeline comments (ms offsets) on the graded take. */
  annotations?: readonly WrittenAnswerAnnotation[];
  light?: boolean;
  /** Off hides whiteboard takes; the playback callable re-checks the flag for each file. */
  whiteboardEnabled?: boolean;
  startingPage?: WhiteboardStartingPage;
  /** Injected by tests and the DEV harness only. */
  fetchPlayback?: FetchPlayback;
}

export const ResponsePlaybackCard: React.FC<ResponsePlaybackCardProps> = ({
  whiteboardEnabled = false,
  startingPage,
  ...props
}) => {
  const whiteboardTake = selectWhiteboardTake(
    props.answers,
    props.questionId,
    'primary',
    props.gradedTakeIndex,
    props.artifactArchive
  );
  // With the whiteboard off, a whiteboard take stays invisible rather than playing as bare audio.
  if (whiteboardTake) {
    const { light: _light, ...whiteboardProps } = props;
    return whiteboardEnabled ? (
      <WhiteboardPlaybackCard
        {...whiteboardProps}
        startingPage={startingPage}
      />
    ) : null;
  }
  return <AudioPlaybackCard {...props} />;
};

const AudioPlaybackCard: React.FC<
  Omit<ResponsePlaybackCardProps, 'whiteboardEnabled' | 'startingPage'>
> = ({
  sessionId,
  responseKey,
  questionId,
  answers,
  artifactArchive,
  gradedTakeIndex,
  annotations,
  light = true,
  fetchPlayback,
}) => {
  const { t } = useTranslation();
  const [seek, setSeek] = useState({ ms: 0, nonce: 0 });
  const take = selectPlaybackTake(
    answers,
    questionId,
    'primary',
    gradedTakeIndex,
    artifactArchive
  );
  // Reset a stale comment seek when the pinned take changes underneath us.
  const [seekTakeKey, setSeekTakeKey] = useState<string | undefined>(
    take?.artifact.id
  );
  if (take?.artifact.id !== seekTakeKey) {
    setSeekTakeKey(take?.artifact.id);
    setSeek({ ms: 0, nonce: 0 });
  }
  const timelineComments = useMemo(
    () =>
      [...(annotations ?? [])]
        .filter(
          (a) =>
            (a.comment ?? '').trim() ||
            (a.rubricCriteria?.length ?? 0) > 0 ||
            (a.bankComments?.length ?? 0) > 0
        )
        .sort((a, b) => a.from - b.from),
    [annotations]
  );
  const entry = take ? artifactArchive?.[take.artifact.id] : undefined;
  const archiveState = resolveArtifactPlaybackState(entry);

  const { state, load } = useQuizArtifactPlayback(
    take && responseKey
      ? {
          sessionId,
          responseKey,
          questionId,
          slot: take.artifact.slot,
          artifactId: take.artifact.id,
        }
      : null,
    fetchPlayback
  );

  if (!take) return null;

  const labelCls = light ? 'text-slate-500' : 'text-slate-300';
  const bodyCls = light ? 'text-slate-600' : 'text-slate-300';
  const noticeCls = light
    ? 'border-slate-200 bg-slate-50'
    : 'border-slate-700 bg-slate-800/60';
  const commentHoverCls = light
    ? 'hover:bg-slate-100'
    : 'hover:bg-slate-700/60';
  const retryCls = light
    ? 'border-slate-300 text-slate-700 hover:bg-slate-100'
    : 'border-slate-600 text-slate-200 hover:bg-slate-700/60';

  const notice = (
    icon: React.ReactNode,
    message: string,
    tone: 'neutral' | 'warning' = 'neutral'
  ) => (
    <div
      className={`mt-3 flex items-start gap-2 rounded-2xl border px-3 py-2 ${noticeCls}`}
    >
      <span
        className={`mt-0.5 shrink-0 ${
          tone === 'warning'
            ? light
              ? 'text-amber-600'
              : 'text-amber-300'
            : labelCls
        }`}
      >
        {icon}
      </span>
      <p className={`text-xs ${bodyCls}`}>{message}</p>
    </div>
  );

  const unavailableMessage = (reason: PlaybackUnavailableReason): string =>
    reason === 'deleted'
      ? t('quizMediaResponse.playback.deleted')
      : reason === 'failed'
        ? t('quizMediaResponse.playback.failed')
        : reason === 'too-large'
          ? t('quizMediaResponse.playback.tooLarge')
          : reason === 'no-recording'
            ? t('quizMediaResponse.playback.missing')
            : t('quizMediaResponse.playback.archiving');

  const playerShowing = archiveState === 'playable' && state.phase === 'ready';

  const body = () => {
    // Archive state comes off the student's own response doc, so the honest
    // state renders without spending a Drive call on a take that can't play.
    if (archiveState === 'archiving') {
      return notice(
        <Hourglass aria-hidden className="h-4 w-4" />,
        t('quizMediaResponse.playback.archiving')
      );
    }
    if (archiveState === 'failed') {
      return notice(
        <Hourglass aria-hidden className="h-4 w-4" />,
        t('quizMediaResponse.playback.failed')
      );
    }
    if (archiveState === 'lost') {
      return notice(
        <AlertTriangle aria-hidden className="h-4 w-4" />,
        t('quizMediaResponse.playback.lost'),
        'warning'
      );
    }
    if (archiveState === 'deleted') {
      return notice(
        <AlertTriangle aria-hidden className="h-4 w-4" />,
        t('quizMediaResponse.playback.deleted'),
        'warning'
      );
    }

    if (state.phase === 'ready') {
      return (
        <>
          <TakeReviewPlayer
            key={state.url}
            src={state.url}
            durationMs={state.durationMs || (take.artifact.durationMs ?? 0)}
            light={light}
            autoPlay
            seekToMs={seek.ms}
            seekNonce={seek.nonce}
          />
          {timelineComments.length > 0 && (
            <ul className="mt-2 flex flex-col gap-1.5">
              {timelineComments.map((a) => (
                <li key={a.id}>
                  <button
                    {...tourAttr('student.quiz.playback-comment')}
                    type="button"
                    onClick={() =>
                      setSeek((prev) => ({
                        ms: Math.max(0, a.from),
                        nonce: prev.nonce + 1,
                      }))
                    }
                    className={`flex w-full items-start gap-2 rounded-2xl border px-3 py-2 text-left transition focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue-primary ${noticeCls} ${commentHoverCls}`}
                  >
                    <span
                      className={`shrink-0 font-mono text-xs tabular-nums ${labelCls}`}
                    >
                      {formatTimecode(a.from)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <RubricStrandPills tags={a.rubricCriteria} />
                      <CommentBankPills tags={a.bankComments} />
                      {a.comment && (
                        <span className={`block text-xs ${bodyCls}`}>
                          {a.comment}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      );
    }
    if (state.phase === 'unavailable') {
      return notice(
        <AlertTriangle aria-hidden className="h-4 w-4" />,
        unavailableMessage(state.reason),
        'warning'
      );
    }
    if (state.phase === 'error') {
      return (
        <div className="mt-3">
          {notice(
            <AlertTriangle aria-hidden className="h-4 w-4" />,
            t('quizMediaResponse.playback.error'),
            'warning'
          )}
          <button
            {...tourAttr('student.quiz.playback-retry')}
            type="button"
            onClick={load}
            className={`mt-2 inline-flex items-center gap-2 rounded-2xl border px-3 py-1.5 text-xs font-bold transition focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue-primary ${retryCls}`}
          >
            {t('quizMediaResponse.playback.retry')}
          </button>
        </div>
      );
    }

    return (
      <Button
        {...tourAttr('student.quiz.playback-load')}
        type="button"
        onClick={load}
        disabled={state.phase === 'loading'}
        textCase="sentence"
        shape="xl"
        className="mt-3"
      >
        {state.phase === 'loading' ? (
          <Loader2 aria-hidden className="h-4 w-4 motion-safe:animate-spin" />
        ) : (
          <Play aria-hidden className="h-4 w-4" />
        )}
        {state.phase === 'loading'
          ? t('quizMediaResponse.playback.loading')
          : t('quizMediaResponse.playback.play')}
      </Button>
    );
  };

  return (
    <div>
      <SectionLabel
        as="p"
        size="micro"
        tracking="wider"
        tone={light ? 'muted' : 'onDarkSlate'}
        space="none"
      >
        {t('quizMediaResponse.playback.label')}
      </SectionLabel>
      {gradedTakeIndex !== undefined && (
        <p className={`mt-0.5 text-xs ${bodyCls}`}>
          {t('quizMediaResponse.playback.gradedTake', {
            n: take.displayIndex,
          })}
        </p>
      )}
      {timelineComments.length > 0 && (
        <p className={`mt-0.5 text-xs ${bodyCls}`}>
          {t('quizMediaResponse.playback.commentsHint')}
        </p>
      )}
      {/* Live only for notices; the player's progress bar must not chatter. */}
      <div aria-live={playerShowing ? undefined : 'polite'}>{body()}</div>
    </div>
  );
};
