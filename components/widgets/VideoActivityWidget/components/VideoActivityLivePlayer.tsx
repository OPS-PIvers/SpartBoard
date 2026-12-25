import { Button } from '@/components/common/Button';
import { plainPromptText } from '@/utils/promptMath';
import { useBlockReload } from '@/utils/reloadBlockers';
import { PromptText } from '@/components/common/PromptText';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import React, { useMemo, useRef, useState } from 'react';
import {
  Captions,
  CheckCircle2,
  Eye,
  BarChart3,
  ListOrdered,
  Pause,
  Play,
  Square,
  Users,
  X,
} from 'lucide-react';
import type {
  VideoActivityPublicQuestion,
  VideoActivityNote,
  VideoActivityQuestion,
  VideoActivityResponse,
  VideoActivitySession,
} from '@/types';
import { useAuth } from '@/context/useAuth';
import { canShowJoinCode, classBuildingIds } from '@/utils/anonymousJoin';
import { useDashboard } from '@/context/useDashboard';
import { useDialog } from '@/context/useDialog';
import { useAssignmentPseudonymsMulti } from '@/hooks/useAssignmentPseudonyms';
import { useLtiSessionNames } from '@/hooks/useLtiSessionNames';
import { ltiSectionsKey } from '@/utils/ltiSectionsKey';
import { useVideoActivityKeyQuestions } from '@/hooks/useVideoActivityKeyQuestions';
import {
  useVideoActivityLiveControls,
  type VideoActivityLiveControls,
} from '@/hooks/useVideoActivityLiveControls';
import { useCaptionsPreference } from '@/hooks/useCaptionsPreference';
import { VideoPlayer } from '@/components/videoActivity/VideoPlayer';
import { NoteOverlay } from '@/components/videoActivity/NoteOverlay';
import { MonitorHeader } from '@/components/widgets/QuizWidget/components/monitor/MonitorHeader';
import { MonitorFooterButton } from '@/components/widgets/QuizWidget/components/monitor/MonitorFooterButton';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import {
  SessionBadge,
  type SessionTone,
} from '@/components/common/sessionViews';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { studentQuestionsFromSession } from '@/utils/videoActivityPublicQuestions';
import {
  computeSkippedOnSeek,
  initialVideoActivityLiveState,
  liveQuestionState,
  questionCrossed,
  whoHasntAnswered,
  type LiveQuestionState,
} from '@/utils/videoActivityLive';
import {
  deriveVaLiveState,
  openLiveQuestionId,
} from '@/utils/videoActivityState';
import { logError } from '@/utils/logError';
import { VideoActivityLiveAggregate } from './VideoActivityLiveAggregate';
import { useViewAsOutward, VIEW_AS_WRITES } from '@/hooks/useViewAsOutward';
import { StopPicture } from '@/components/videoActivity/StopPicture';
import { SectionLabel } from '@/components/common/SectionLabel';

interface VideoActivityLivePlayerProps {
  session: VideoActivitySession;
  responses: VideoActivityResponse[];
  onEnd: () => Promise<void>;
  onBack?: () => void;
  controls?: VideoActivityLiveControls;
}

const SEEK_SETTLE_TICKS = 12;
const OVERSHOOT_SECONDS = 1;
const NOTE_LATE_SECONDS = 2;

const CHIP: Record<LiveQuestionState, { tone: SessionTone; label: string }> = {
  upcoming: { tone: 'neutral', label: 'Upcoming' },
  open: { tone: 'success', label: 'Open' },
  closed: { tone: 'info', label: 'Closed' },
  skipped: { tone: 'warn', label: 'Skipped' },
};

const formatClock = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const correctSet = (key: VideoActivityQuestion | undefined): Set<string> =>
  new Set(
    (key?.correctAnswer ?? '')
      .split('|')
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
  );

const answersFor = (
  responses: VideoActivityResponse[],
  questionId: string
): string[] =>
  responses.flatMap((r) =>
    r.answers.filter((a) => a.questionId === questionId).map((a) => a.answer)
  );

export const VideoActivityLivePlayer: React.FC<
  VideoActivityLivePlayerProps
> = ({ session, responses, onEnd, onBack, controls: controlsOverride }) => {
  const auth = useAuth();
  const { orgId } = auth;
  const { rosters, addToast } = useDashboard();
  const joinCodeAllowed = canShowJoinCode(
    auth,
    classBuildingIds(session, rosters)
  );
  const { showConfirm } = useDialog();
  const outward = useViewAsOutward();
  const ownControls = useVideoActivityLiveControls(
    controlsOverride ? null : session.id
  );
  const controls = controlsOverride ?? ownControls;
  const live = session.live ?? initialVideoActivityLiveState(0);
  const { questions: keyQuestions } = useVideoActivityKeyQuestions(session);

  const questions = useMemo(
    () =>
      [
        ...studentQuestionsFromSession({
          questions: session.questions,
          publicQuestions: session.publicQuestions,
        }),
      ].sort((a, b) => a.timestamp - b.timestamp),
    [session.questions, session.publicQuestions]
  );
  const keyById = useMemo(
    () => new Map(keyQuestions.map((q) => [q.id, q])),
    [keyQuestions]
  );

  const sessionClassIds = useMemo(() => {
    if (session.classIds && session.classIds.length > 0)
      return session.classIds;
    return session.classId ? [session.classId] : [];
  }, [session.classIds, session.classId]);
  const { byStudentUid: classLinkNames } = useAssignmentPseudonymsMulti(
    session.id,
    sessionClassIds,
    orgId
  );
  const ltiNames = useLtiSessionNames(
    session.id,
    session.ltiNrps === true,
    'va',
    ltiSectionsKey(session)
  );
  const byStudentUid = useMemo(() => {
    if (ltiNames.size === 0) return classLinkNames;
    const merged = new Map(classLinkNames);
    for (const [uid, name] of ltiNames) {
      if (!merged.has(uid)) merged.set(uid, name);
    }
    return merged;
  }, [classLinkNames, ltiNames]);
  const rosterStudents = useMemo(
    () =>
      rosters
        .filter((r) => session.rosterIds?.includes(r.id))
        .flatMap((r) => r.students),
    [rosters, session.rosterIds]
  );

  const [playing, setPlaying] = useState(false);
  const [seekRequest, setSeekRequest] = useState<{
    time: number;
    nonce: number;
  } | null>(null);
  const [clock, setClock] = useState({
    current: live.playheadSeconds,
    duration: 0,
  });
  const [scrub, setScrub] = useState<number | null>(null);
  const [whoOpen, setWhoOpen] = useState(false);
  const [ending, setEnding] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [captionsAvailable, setCaptionsAvailable] = useState(false);
  const { captionsOn, toggleCaptions } = useCaptionsPreference();

  const playheadRef = useRef(live.playheadSeconds);
  const prevRef = useRef(live.playheadSeconds > 0 ? live.playheadSeconds : -1);
  const pendingSeekRef = useRef<{ target: number; ticksLeft: number } | null>(
    null
  );
  const firedRef = useRef<Set<string>>(new Set());
  const [note, setNote] = useState<VideoActivityNote | null>(null);
  const shownNotesRef = useRef<Map<string, number>>(new Map());
  const startSecondsRef = useRef(live.playheadSeconds);

  const report = (context: string) => (err: unknown) => {
    logError(`VideoActivityLivePlayer.${context}`, err, {
      sessionId: session.id,
    });
    addToast('Could not update the session. Try again.', 'error');
  };

  const pacing = deriveVaLiveState(session);
  useBlockReload(pacing.phase !== 'ended', 'live-video');
  const openId = openLiveQuestionId(pacing);
  const resultsShown = pacing.phase === 'question' && pacing.resultsShown;
  const openQuestion = openId
    ? (questions.find((q) => q.id === openId) ?? null)
    : null;
  const joined = responses.length;
  const answeredCount = openId
    ? responses.filter((r) => r.answers.some((a) => a.questionId === openId))
        .length
    : 0;
  const className =
    [session.periodNames?.[0], session.assignmentName].find(Boolean) ??
    session.activityTitle;

  const requestSeek = (time: number) => {
    const target = Math.max(0, time);
    pendingSeekRef.current = { target, ticksLeft: SEEK_SETTLE_TICKS };
    for (const [id, timestamp] of shownNotesRef.current) {
      if (timestamp >= target) shownNotesRef.current.delete(id);
    }
    setNote(null);
    prevRef.current = target;
    playheadRef.current = target;
    setClock((c) => ({ ...c, current: target }));
    setSeekRequest((prev) => ({ time: target, nonce: (prev?.nonce ?? 0) + 1 }));
  };

  const newlySkipped = (
    from: number,
    to: number,
    exceptId?: string
  ): string[] => {
    const pool = exceptId
      ? questions.filter((q) => q.id !== exceptId)
      : questions;
    const next = computeSkippedOnSeek(from, to, pool, live);
    return next.skippedQuestionIds.filter(
      (id) => !live.skippedQuestionIds.includes(id)
    );
  };

  const handleTick = (
    seconds: number,
    duration: number,
    isPlaying: boolean
  ) => {
    playheadRef.current = seconds;
    if (
      Math.floor(seconds) !== Math.floor(clock.current) ||
      (duration > 0 && duration !== clock.duration)
    ) {
      setClock({ current: seconds, duration });
    }
    const pending = pendingSeekRef.current;
    if (pending) {
      pending.ticksLeft -= 1;
      if (Math.abs(seconds - pending.target) < 1 || pending.ticksLeft <= 0) {
        pendingSeekRef.current = null;
        prevRef.current = seconds;
      }
      return;
    }
    if (note) return;
    const prev = prevRef.current;
    prevRef.current = seconds;
    if (!isPlaying || openId) return;
    const crossed = questionCrossed(prev, seconds, questions, {
      askedQuestionIds: [...live.askedQuestionIds, ...firedRef.current],
      skippedQuestionIds: live.skippedQuestionIds,
    });
    const due = noteDue(session.notes, seconds, shownNotesRef.current);
    if (due && (!crossed || due.timestamp < crossed.timestamp)) {
      setPlaying(false);
      if (crossed || seconds - due.timestamp > OVERSHOOT_SECONDS)
        requestSeek(due.timestamp);
      shownNotesRef.current.set(due.id, due.timestamp);
      setNote(due);
      return;
    }
    if (!crossed) return;
    firedRef.current.add(crossed.id);
    setPlaying(false);
    if (seconds - crossed.timestamp > OVERSHOOT_SECONDS)
      requestSeek(crossed.timestamp);
    controls
      .openQuestion(crossed.id, crossed.timestamp)
      .catch(report('openQuestion'));
  };

  const commitScrub = () => {
    if (scrub === null) return;
    const target = scrub;
    setScrub(null);
    const skipped = newlySkipped(playheadRef.current, target);
    requestSeek(target);
    if (skipped.length > 0)
      controls.skip(skipped, target).catch(report('skip'));
  };

  const jumpTo = async (q: VideoActivityPublicQuestion) => {
    const skipped = newlySkipped(playheadRef.current, q.timestamp, q.id);
    firedRef.current.add(q.id);
    setPlaying(false);
    setWhoOpen(false);
    requestSeek(q.timestamp);
    try {
      if (skipped.length > 0) await controls.skip(skipped, q.timestamp);
      await controls.openQuestion(q.id, q.timestamp);
    } catch (err) {
      report('jump')(err);
    }
  };

  const handleResume = () => {
    setWhoOpen(false);
    prevRef.current = playheadRef.current;
    setPlaying(true);
    controls.resume(playheadRef.current).catch(report('resume'));
  };

  const handleStart = () => {
    setPlaying(true);
    controls.start().catch(report('start'));
  };

  const handleEnd = async () => {
    if (outward.locked) return;
    const ok = await showConfirm(
      'End this live session? Students can no longer answer. Responses are kept in Results.',
      { title: 'End session', variant: 'warning', confirmLabel: 'End' }
    );
    if (!ok) return;
    outward.audit('End session', VIEW_AS_WRITES.end);
    setEnding(true);
    setPlaying(false);
    try {
      await controls.end(playheadRef.current);
      await onEnd();
    } catch (err) {
      report('end')(err);
    } finally {
      setEnding(false);
    }
  };

  const endButton = (
    <Button
      type="button"
      variant="danger"
      size="xs"
      textCase="sentence"
      {...tourAttr('video-activity.live-end')}
      onClick={() => void handleEnd()}
      disabled={ending || outward.locked}
      title={outward.lockedTitle}
      isLoading={ending}
      icon={
        <Square
          aria-hidden
          style={{ width: 'min(12px, 4cqmin)', height: 'min(12px, 4cqmin)' }}
        />
      }
    >
      End
    </Button>
  );

  if (pacing.phase === 'ended') {
    return (
      <div className="flex flex-col h-full font-sans bg-slate-50">
        <MonitorHeader
          onBack={onBack}
          status="ended"
          title={className}
          accent={LIBRARY_HEADER_ACCENTS['video-activity']}
          backAnchor={tourAttr('video-activity.live-back')}
        />
        <ScaledEmptyState icon={CheckCircle2} title="Session ended" />
      </div>
    );
  }

  if (pacing.phase === 'lobby') {
    const joinUrl = `${window.location.origin}/activity/${encodeURIComponent(session.id)}`;
    const showJoin = joinCodeAllowed;
    return (
      <div className="flex flex-col h-full font-sans bg-slate-50">
        <MonitorHeader
          onBack={onBack}
          status="paused"
          label="Not started"
          title={className}
          accent={LIBRARY_HEADER_ACCENTS['video-activity']}
          backAnchor={tourAttr('video-activity.live-back')}
          actions={endButton}
        />
        <div
          className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center justify-center text-center"
          style={{
            gap: 'min(16px, 4cqmin)',
            padding: 'min(16px, 4cqmin)',
            paddingBottom: 'min(24px, 6cqmin)',
          }}
          data-testid="va-live-lobby"
        >
          {showJoin && (
            <div
              className="flex items-center"
              style={{ gap: 'min(16px, 4cqmin)' }}
            >
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(joinUrl)}`}
                alt="Join QR code"
                className="rounded-xl bg-white border border-slate-200"
                style={{
                  width: 'min(220px, 40cqmin)',
                  height: 'min(220px, 40cqmin)',
                  padding: 'min(8px, 1.5cqmin)',
                }}
              />
              <div className="flex flex-col items-start text-left min-w-0">
                <SectionLabel
                  as="span"
                  size="inherit"
                  tracking="wider"
                  block={false}
                  style={{
                    fontSize:
                      'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  Join at
                </SectionLabel>
                <code
                  data-testid="va-live-join-url"
                  className="font-bold text-brand-blue-primary break-all"
                  style={{
                    fontSize:
                      'calc(min(18px, 5cqmin) * var(--widget-text-scale, 1))',
                  }}
                >
                  {joinUrl.replace(/^https?:\/\//, '')}
                </code>
              </div>
            </div>
          )}
          <div
            className="font-black text-slate-800 leading-none"
            style={{
              fontSize:
                'calc(min(64px, 18cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {joined}
          </div>
          <div
            className="font-bold text-slate-600"
            style={{
              fontSize: 'calc(min(16px, 5cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            joined
          </div>
          <Button
            {...tourAttr('video-activity.live-start')}
            type="button"
            onClick={handleStart}
            textCase="sentence"
            size="sm"
            shape="xl"
            style={{
              gap: 'min(8px, 2cqmin)',
              fontSize:
                'calc(min(18px, 5.5cqmin) * var(--widget-text-scale, 1))',
              padding: 'min(12px, 3cqmin) min(28px, 7cqmin)',
            }}
          >
            <Play
              aria-hidden="true"
              style={{
                width: 'min(20px, 5.5cqmin)',
                height: 'min(20px, 5.5cqmin)',
              }}
            />
            Start
          </Button>
        </div>
      </div>
    );
  }

  const openKey = openQuestion ? keyById.get(openQuestion.id) : undefined;
  const revealed = pacing.phase === 'question' && pacing.answerRevealed;
  const openAnswers = openQuestion
    ? answersFor(responses, openQuestion.id)
    : [];
  const who = openId
    ? whoHasntAnswered(openId, responses, rosterStudents, byStudentUid)
    : null;
  const statusLabel = openQuestion
    ? 'Question open'
    : playing
      ? 'Playing'
      : 'Paused';
  const sliderValue = scrub ?? clock.current;
  const duration = Math.max(clock.duration, sliderValue);

  const shownNote = openQuestion ? null : note;
  const held = openQuestion !== null || shownNote !== null;

  const continueFromNote = () => {
    setNote(null);
    setPlaying(true);
  };

  const videoPlayer = (
    <VideoPlayer
      youtubeUrl={session.youtubeUrl}
      questions={questions}
      answeredQuestionIds={EMPTY_SET}
      onQuestionTrigger={NOOP}
      onVideoEnd={() => setPlaying(false)}
      questionVisible={held}
      allowSkipping
      autoPlay
      paused={!playing}
      teacherMode
      onTick={handleTick}
      // eslint-disable-next-line react-hooks/refs -- initial playhead, never reassigned
      startSeconds={startSecondsRef.current}
      seekRequest={seekRequest}
      clip={session.clip}
      onCaptionsAvailable={setCaptionsAvailable}
    />
  );
  const questionBody = openQuestion && (
    <LiveQuestionBody
      question={openQuestion}
      keyQuestion={openKey}
      answers={openAnswers}
      resultsShown={resultsShown}
      revealed={revealed}
    />
  );

  return (
    <div className="flex flex-col h-full font-sans bg-slate-50">
      <MonitorHeader
        onBack={onBack}
        status="live"
        title={className}
        accent={LIBRARY_HEADER_ACCENTS['video-activity']}
        backAnchor={tourAttr('video-activity.live-back')}
        actions={endButton}
      />
      <div
        className="flex-1 min-h-0 flex"
        style={{ gap: 'min(10px, 2cqmin)', padding: 'min(10px, 2cqmin)' }}
      >
        <div
          className="flex-1 min-w-0 flex flex-col"
          style={{ gap: 'min(8px, 1.5cqmin)' }}
        >
          <div className="relative flex-1 min-h-0 rounded-xl overflow-hidden bg-black">
            <div className="absolute inset-0">{videoPlayer}</div>
            {shownNote && (
              <div
                className="absolute inset-0 z-20 flex overflow-y-auto bg-black/60"
                style={{ padding: 'min(16px, 3.5cqmin)' }}
                data-testid="va-live-note"
              >
                <div className="m-auto w-full max-w-xl">
                  <NoteOverlay
                    note={shownNote}
                    onContinue={continueFromNote}
                    continueAnchor={tourAttr(
                      'video-activity.live-note-continue'
                    )}
                  />
                </div>
              </div>
            )}
            {openQuestion && (
              <div
                className="absolute inset-0 bg-white/95 overflow-y-auto flex flex-col"
                style={{
                  gap: 'min(12px, 2.5cqmin)',
                  padding: 'min(16px, 3.5cqmin)',
                  paddingBottom: 'min(24px, 5cqmin)',
                }}
                data-testid="va-live-question"
              >
                <div
                  className="flex items-center flex-wrap"
                  style={{ gap: 'min(8px, 2cqmin)' }}
                >
                  <div className="relative">
                    <button
                      {...tourAttr('video-activity.live-who-open')}
                      type="button"
                      onClick={() => setWhoOpen((v) => !v)}
                      aria-expanded={whoOpen}
                      className="inline-flex items-center rounded-lg bg-slate-100 hover:bg-slate-200 font-bold text-slate-700 transition-colors"
                      style={{
                        gap: 'min(6px, 1.5cqmin)',
                        fontSize:
                          'calc(min(14px, 4.5cqmin) * var(--widget-text-scale, 1))',
                        padding: 'min(6px, 1.5cqmin) min(10px, 2.5cqmin)',
                      }}
                      title="Who hasn't answered?"
                    >
                      <Users
                        aria-hidden="true"
                        style={{
                          width: 'min(16px, 4.5cqmin)',
                          height: 'min(16px, 4.5cqmin)',
                        }}
                      />
                      {answeredCount} of {joined} answered
                    </button>
                    {whoOpen && who && (
                      <WhoHasntAnsweredPopover
                        notAnswered={who.notAnswered}
                        notJoined={who.notJoined}
                        onClose={() => setWhoOpen(false)}
                      />
                    )}
                  </div>
                  <div className="flex-1" />
                  <MonitorFooterButton
                    label={resultsShown ? 'Hide results' : 'Show results'}
                    anchor={tourAttr('video-activity.live-show-results')}
                    icon={BarChart3}
                    pressed={resultsShown}
                    onClick={() =>
                      void controls
                        .showResults(!resultsShown)
                        .catch(report('showResults'))
                    }
                  />
                  {/* A short answer has no answer to reveal. */}
                  {!revealed && openQuestion?.type !== 'SA' && (
                    <MonitorFooterButton
                      label="Reveal answer"
                      anchor={tourAttr('video-activity.live-reveal-answer')}
                      icon={Eye}
                      onClick={() =>
                        void controls
                          .revealAnswer(true, openKey?.correctAnswer ?? null)
                          .catch(report('revealAnswer'))
                      }
                    />
                  )}
                  <MonitorFooterButton
                    tone="primary"
                    label="Resume"
                    anchor={tourAttr('video-activity.live-resume')}
                    icon={Play}
                    onClick={handleResume}
                  />
                </div>
                {questionBody}
              </div>
            )}
          </div>
          <div
            className="flex items-center shrink-0"
            style={{ gap: 'min(10px, 2cqmin)' }}
          >
            <Button
              {...tourAttr('video-activity.live-play-toggle')}
              type="button"
              onClick={() => setPlaying((p) => !p)}
              disabled={held}
              aria-label={playing ? 'Pause video' : 'Play video'}
              textCase="sentence"
              size="sm"
              shape="pill"
              style={{
                width: 'min(36px, 9cqmin)',
                height: 'min(36px, 9cqmin)',
              }}
            >
              {playing && !openQuestion ? (
                <Pause
                  aria-hidden="true"
                  style={{
                    width: 'min(18px, 4.5cqmin)',
                    height: 'min(18px, 4.5cqmin)',
                  }}
                />
              ) : (
                <Play
                  aria-hidden="true"
                  style={{
                    width: 'min(18px, 4.5cqmin)',
                    height: 'min(18px, 4.5cqmin)',
                  }}
                />
              )}
            </Button>
            <span
              className="font-bold text-slate-600 shrink-0"
              style={{
                fontSize:
                  'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
              }}
              data-testid="va-live-status"
            >
              {statusLabel}
            </span>
            <input
              {...tourAttr('video-activity.live-scrub')}
              type="range"
              min={0}
              max={Math.max(1, Math.ceil(duration))}
              step={1}
              value={Math.floor(sliderValue)}
              disabled={held}
              aria-label="Video position"
              onChange={(e) => setScrub(Number(e.target.value))}
              onPointerUp={commitScrub}
              onKeyUp={commitScrub}
              onBlur={commitScrub}
              className="flex-1 min-w-0 accent-brand-blue-primary disabled:opacity-40"
            />
            <span
              className="font-mono text-slate-600 shrink-0 tabular-nums"
              style={{
                fontSize:
                  'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {formatClock(sliderValue)} / {formatClock(clock.duration)}
            </span>
            {captionsAvailable && (
              <button
                {...tourAttr('video-activity.live-captions')}
                type="button"
                onClick={toggleCaptions}
                aria-pressed={captionsOn}
                className={`inline-flex items-center shrink-0 rounded-lg border font-bold transition-colors ${
                  captionsOn
                    ? 'bg-brand-blue-primary border-brand-blue-primary text-white hover:bg-brand-blue-dark'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
                style={{
                  gap: 'min(6px, 1.5cqmin)',
                  fontSize:
                    'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
                  padding: 'min(6px, 1.5cqmin) min(10px, 2.5cqmin)',
                }}
              >
                <Captions
                  aria-hidden="true"
                  style={{
                    width: 'min(14px, 4cqmin)',
                    height: 'min(14px, 4cqmin)',
                  }}
                />
                <span className="@max-[28rem]:sr-only">Captions</span>
              </button>
            )}
            <button
              {...tourAttr('video-activity.live-list-toggle')}
              type="button"
              onClick={() => setListOpen((v) => !v)}
              aria-pressed={listOpen}
              className={`inline-flex items-center shrink-0 rounded-lg border font-bold transition-colors ${
                listOpen
                  ? 'bg-brand-blue-primary border-brand-blue-primary text-white hover:bg-brand-blue-dark'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
              }`}
              style={{
                gap: 'min(6px, 1.5cqmin)',
                fontSize:
                  'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
                padding: 'min(6px, 1.5cqmin) min(10px, 2.5cqmin)',
              }}
            >
              <ListOrdered
                aria-hidden="true"
                style={{
                  width: 'min(14px, 4cqmin)',
                  height: 'min(14px, 4cqmin)',
                }}
              />
              Questions
            </button>
          </div>
        </div>
        {listOpen && (
          <aside
            className="shrink-0 flex flex-col min-h-0 rounded-xl bg-white/70 border border-slate-200"
            style={{ width: 'min(280px, 34cqw)' }}
            aria-label="Questions"
          >
            <SectionLabel
              as="div"
              size="inherit"
              weight="black"
              space="none"
              className="shrink-0"
              style={{
                fontSize:
                  'calc(min(10px, 3cqmin) * var(--widget-text-scale, 1))',
                padding: 'min(8px, 2cqmin) min(10px, 2.5cqmin)',
              }}
            >
              Questions · {questions.length}
            </SectionLabel>
            <ol
              className="flex-1 min-h-0 overflow-y-auto flex flex-col"
              style={{
                gap: 'min(4px, 1cqmin)',
                padding: '0 min(6px, 1.5cqmin)',
                paddingBottom: 'min(12px, 3cqmin)',
              }}
            >
              {questions.map((q, i) => {
                const state = liveQuestionState(q.id, live);
                const chip = CHIP[state];
                return (
                  <li key={q.id}>
                    <button
                      {...tourFieldAttr(
                        'video-activity.live-jump-question',
                        'video-activity',
                        q.id
                      )}
                      type="button"
                      onClick={() => void jumpTo(q)}
                      disabled={state === 'open'}
                      className={`w-full text-left rounded-lg flex flex-col transition-colors ${
                        state === 'open'
                          ? 'bg-emerald-50 border border-emerald-200'
                          : 'hover:bg-slate-100 border border-transparent'
                      }`}
                      style={{
                        gap: 'min(2px, 0.5cqmin)',
                        padding: 'min(6px, 1.5cqmin) min(8px, 2cqmin)',
                      }}
                      title={
                        state === 'open' ? undefined : 'Open this question'
                      }
                    >
                      <span
                        className="flex items-center"
                        style={{ gap: 'min(6px, 1.5cqmin)' }}
                      >
                        <span
                          className="font-mono font-bold text-slate-500 tabular-nums"
                          style={{
                            fontSize:
                              'calc(min(11px, 3.2cqmin) * var(--widget-text-scale, 1))',
                          }}
                        >
                          {formatClock(q.timestamp)}
                        </span>
                        <SessionBadge tone={chip.tone} label={chip.label} />
                      </span>
                      <span
                        className="text-slate-700 line-clamp-2"
                        style={{
                          fontSize:
                            'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
                        }}
                      >
                        {i + 1}. {plainPromptText(q.text)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </aside>
        )}
      </div>
    </div>
  );
};

const noteDue = (
  notes: VideoActivityNote[] | undefined,
  seconds: number,
  shown: ReadonlyMap<string, number>
): VideoActivityNote | null => {
  let first: VideoActivityNote | null = null;
  for (const n of notes ?? []) {
    if (shown.has(n.id)) continue;
    if (seconds < n.timestamp || seconds - n.timestamp > NOTE_LATE_SECONDS)
      continue;
    if (!first || n.timestamp < first.timestamp) first = n;
  }
  return first;
};

const EMPTY_SET = new Set<string>();
const NOOP = () => undefined;

const LiveQuestionBody: React.FC<{
  question: VideoActivityPublicQuestion;
  keyQuestion: VideoActivityQuestion | undefined;
  answers: string[];
  resultsShown: boolean;
  revealed: boolean;
}> = ({ question, keyQuestion, answers, resultsShown, revealed }) => {
  const fibKey =
    revealed && keyQuestion && question.type === 'FIB' ? (
      <p
        className="inline-flex items-center font-bold text-emerald-700"
        style={{
          gap: 'min(6px, 1.5cqmin)',
          fontSize: 'calc(min(20px, 6cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        <CheckCircle2
          aria-hidden="true"
          style={{ width: '1em', height: '1em' }}
        />
        Answer: {keyQuestion.correctAnswer}
      </p>
    ) : null;
  return (
    <>
      <p
        className="font-bold text-slate-800 leading-snug whitespace-pre-line wrap-break-word"
        style={{
          fontSize: 'calc(min(28px, 7cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        <PromptText text={question.text} />
      </p>
      <StopPicture
        fileId={question.imageDriveFileId}
        className="max-h-[30cqh]"
      />
      {resultsShown ? (
        <VideoActivityLiveAggregate
          question={question}
          keyQuestion={keyQuestion}
          answers={answers}
          answerRevealed={revealed}
        />
      ) : (
        <LiveOptions
          question={question}
          correct={correctSet(keyQuestion)}
          revealed={revealed}
        />
      )}
      {fibKey}
    </>
  );
};

const LiveOptions: React.FC<{
  question: VideoActivityPublicQuestion;
  correct: Set<string>;
  revealed: boolean;
}> = ({ question, correct, revealed }) => {
  if (question.type === 'FIB' || !question.options) return null;
  const optionSize = 'min(20px, 5.5cqmin)';
  const markSize = 'min(14px, 4cqmin)';

  return (
    <ul className="flex flex-col" style={{ gap: 'min(8px, 2cqmin)' }}>
      {question.options.map((opt, i) => {
        const isCorrect = revealed && correct.has(opt.trim());
        return (
          <li
            key={`${i}-${opt}`}
            className={`flex items-center rounded-xl border ${
              isCorrect
                ? 'border-emerald-400 bg-emerald-50'
                : 'border-slate-200 bg-white'
            }`}
            style={{
              gap: 'min(10px, 2.5cqmin)',
              padding: 'min(10px, 2.5cqmin) min(14px, 3.5cqmin)',
            }}
          >
            <span
              className="font-black text-slate-500 shrink-0"
              style={{
                fontSize: `calc(${optionSize} * var(--widget-text-scale, 1))`,
              }}
            >
              {String.fromCharCode(65 + i)}
            </span>
            <span
              className="flex-1 min-w-0 font-semibold text-slate-800"
              style={{
                fontSize: `calc(${optionSize} * var(--widget-text-scale, 1))`,
              }}
            >
              {opt}
            </span>
            {isCorrect && (
              <span
                className="inline-flex items-center font-bold text-emerald-700 shrink-0"
                style={{
                  gap: 'min(4px, 1cqmin)',
                  fontSize: `calc(${markSize} * var(--widget-text-scale, 1))`,
                }}
              >
                <CheckCircle2
                  aria-hidden="true"
                  style={{ width: '1.1em', height: '1.1em' }}
                />
                Correct
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
};

const WhoHasntAnsweredPopover: React.FC<{
  notAnswered: string[];
  notJoined: string[];
  onClose: () => void;
}> = ({ notAnswered, notJoined, onClose }) => (
  <div
    role="dialog"
    aria-label="Who hasn't answered"
    className="absolute left-0 top-full z-10 mt-1 rounded-xl bg-white border border-slate-200 shadow-lg flex flex-col"
    style={{
      width: 'min(260px, 60cqmin)',
      maxHeight: 'min(320px, 60cqmin)',
    }}
  >
    <div
      className="flex items-center justify-between border-b border-slate-100 shrink-0"
      style={{ padding: 'min(8px, 2cqmin) min(10px, 2.5cqmin)' }}
    >
      <span
        className="font-bold text-slate-700"
        style={{
          fontSize: 'calc(min(13px, 4cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        Who hasn&apos;t answered?
      </span>
      <button
        {...tourAttr('video-activity.live-who-close')}
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="text-slate-500 hover:text-slate-700"
      >
        <X
          aria-hidden="true"
          style={{
            width: 'min(16px, 4.5cqmin)',
            height: 'min(16px, 4.5cqmin)',
          }}
        />
      </button>
    </div>
    <div
      className="overflow-y-auto flex flex-col"
      style={{
        gap: 'min(8px, 2cqmin)',
        padding: 'min(8px, 2cqmin) min(10px, 2.5cqmin)',
        paddingBottom: 'min(14px, 3.5cqmin)',
      }}
    >
      <NameGroup title="Not answered" names={notAnswered} />
      <NameGroup title="Not joined" names={notJoined} />
    </div>
  </div>
);

const NameGroup: React.FC<{ title: string; names: string[] }> = ({
  title,
  names,
}) => (
  <div>
    <SectionLabel
      as="p"
      size="inherit"
      tracking="wider"
      space="none"
      style={{
        fontSize: 'calc(min(10px, 3cqmin) * var(--widget-text-scale, 1))',
      }}
    >
      {title} · {names.length}
    </SectionLabel>
    {names.length === 0 ? (
      <p
        className="text-slate-500"
        style={{
          fontSize: 'calc(min(12px, 3.5cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        None
      </p>
    ) : (
      <ul>
        {names.map((n, i) => (
          <li
            key={`${i}-${n}`}
            className="text-slate-800"
            style={{
              fontSize: 'calc(min(13px, 4cqmin) * var(--widget-text-scale, 1))',
            }}
          >
            {n}
          </li>
        ))}
      </ul>
    )}
  </div>
);
