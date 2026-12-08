/**
 * VideoPlayer — YouTube IFrame player with anti-skip enforcement.
 *
 * Anti-skip mechanism:
 *  - A requestAnimationFrame loop polls getCurrentTime() every ~250 ms.
 *  - `maxAllowedTime` is the furthest point the student is allowed to seek to.
 *    It advances only when a question at that timestamp is answered.
 *  - If the player's current time exceeds maxAllowedTime by more than a small
 *    tolerance, it is seeked back to maxAllowedTime.
 *  - When the playhead reaches a question trigger point, `onQuestionTrigger` is
 *    called and the video is paused.
 */

import { tourAttr } from '@/config/tourAnchors';
import React, {
  useEffect,
  useLayoutEffect,
  useRef,
  useCallback,
  useState,
} from 'react';
import {
  loadYouTubeApi,
  loadYouTubeApiIn,
  YT_PLAYER_STATE,
  extractYouTubeId,
} from '@/utils/youtube';
import type { YTPlayer } from '@/utils/youtube';
import type { VideoActivityNote, VideoActivityPublicQuestion } from '@/types';

const PLAYER_READY_TIMEOUT_MS = 15000;

interface VideoPlayerProps {
  youtubeUrl: string;
  questions: VideoActivityPublicQuestion[];
  /** IDs of already-answered questions — used for anti-skip enforcement. */
  answeredQuestionIds: Set<string>;
  /** Fired when the playhead first reaches a question's timestamp. */
  onQuestionTrigger: (question: VideoActivityPublicQuestion) => void;
  /** Fired when the video ends (after all questions answered). */
  onVideoEnd: () => void;
  /** Whether the overlay is visible (prevents time-tracking while paused for Q). */
  questionVisible: boolean;
  /** Session setting: allow students to scrub ahead. */
  allowSkipping: boolean;
  /** Session setting: start playback automatically on ready. */
  autoPlay: boolean;
  /** Optional seek request issued by parent (e.g., rewind on incorrect answer). */
  seekRequest?: { time: number; nonce: number } | null;
  /** Receives the playhead (seconds) on every poll, for the tab-away log. */
  playheadRef?: React.MutableRefObject<number>;
  /** Holds playback (e.g. the class period paused); playback resumes when cleared. */
  paused?: boolean;
  /** Teacher board mode: no seek lock and no built-in question triggers; the parent paces via onTick. */
  teacherMode?: boolean;
  /** Every poll: playhead, duration and whether the video is playing. */
  onTick?: (seconds: number, durationSeconds: number, playing: boolean) => void;
  /** Where playback starts, in whole seconds. */
  startSeconds?: number;
  /** The teacher's clip range in seconds: playback starts at `start` and ends at `end`. */
  clip?: { start?: number; end?: number };
  /** Note stops: the video pauses on each one once per viewing. */
  notes?: VideoActivityNote[];
  /** Fired when the playhead first reaches a note; pass `questionVisible` while it shows. */
  onNoteTrigger?: (note: VideoActivityNote) => void;
}

const SEEK_TOLERANCE_SECONDS = 0.75;
/** Poll the player state every 250 ms instead of every frame to avoid unnecessary work. */
const POLL_INTERVAL_MS = 250;

export const VideoPlayer: React.FC<VideoPlayerProps> = ({
  youtubeUrl,
  questions,
  answeredQuestionIds,
  onQuestionTrigger,
  onVideoEnd,
  questionVisible,
  allowSkipping,
  autoPlay,
  seekRequest,
  playheadRef,
  paused = false,
  teacherMode = false,
  onTick,
  startSeconds,
  clip,
  notes,
  onNoteTrigger,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const playerRef = useRef<YTPlayer | null>(null);
  const rafRef = useRef<number | null>(null);
  // Poll on the window that shows the video, which stays visible while presenting.
  const rafWinRef = useRef<Window>(window);
  const lastPollRef = useRef<number>(0);
  const triggeredRef = useRef<Set<string>>(new Set());
  const lastSeekNonceRef = useRef<number | null>(seekRequest?.nonce ?? null);
  // Bumped every time polling is stopped so that any in-flight RAF callback from
  // a previous loop (e.g. after a rapid unmount/remount) detects it is orphaned
  // and stops rescheduling instead of running forever.
  const pollGenerationRef = useRef(0);

  // Derive the max time the student may seek to
  const maxAllowedTime = React.useMemo(() => {
    const sortedUnanswered = questions
      .filter((q) => !answeredQuestionIds.has(q.id))
      .sort((a, b) => a.timestamp - b.timestamp);
    const nextUnanswered = sortedUnanswered[0];
    if (nextUnanswered) {
      return nextUnanswered.timestamp + SEEK_TOLERANCE_SECONDS;
    }
    // All questions answered (or no questions at all)
    if (questions.length === 0) return Infinity;
    const maxAnswered = Math.max(
      ...questions
        .filter((q) => answeredQuestionIds.has(q.id))
        .map((q) => q.timestamp)
    );
    return maxAnswered + SEEK_TOLERANCE_SECONDS;
  }, [answeredQuestionIds, questions]);

  // Refs used inside RAF/callbacks — synced via useLayoutEffect so they are
  // always up-to-date before the next paint without triggering extra renders.
  const unansweredRef = useRef<VideoActivityPublicQuestion[]>([]);
  const maxAllowedRef = useRef(maxAllowedTime);
  const questionVisibleRef = useRef(questionVisible || paused);
  const pausedRef = useRef(paused);
  const allowSkippingRef = useRef(allowSkipping);
  const autoPlayRef = useRef(autoPlay);
  const onQuestionTriggerRef = useRef(onQuestionTrigger);
  const onVideoEndRef = useRef(onVideoEnd);
  const teacherModeRef = useRef(teacherMode);
  const onTickRef = useRef(onTick);
  const startSecondsRef = useRef(
    Math.max(startSeconds ?? 0, clip?.start ?? 0) || undefined
  );
  const clipRef = useRef(clip);
  const notesRef = useRef(notes);
  const onNoteTriggerRef = useRef(onNoteTrigger);
  const clipEndedRef = useRef(false);
  const seekRequestRef = useRef(seekRequest);

  useLayoutEffect(() => {
    unansweredRef.current = questions
      .filter((q) => !answeredQuestionIds.has(q.id))
      .sort((a, b) => a.timestamp - b.timestamp);
    maxAllowedRef.current = maxAllowedTime;
  }, [questions, answeredQuestionIds, maxAllowedTime]);

  useLayoutEffect(() => {
    questionVisibleRef.current = questionVisible || paused;
    pausedRef.current = paused;
  }, [questionVisible, paused]);

  useLayoutEffect(() => {
    allowSkippingRef.current = allowSkipping;
    autoPlayRef.current = autoPlay;
    seekRequestRef.current = seekRequest;
  }, [allowSkipping, autoPlay, seekRequest]);

  useLayoutEffect(() => {
    onQuestionTriggerRef.current = onQuestionTrigger;
    onVideoEndRef.current = onVideoEnd;
    teacherModeRef.current = teacherMode;
    onTickRef.current = onTick;
    clipRef.current = clip;
    notesRef.current = notes;
    onNoteTriggerRef.current = onNoteTrigger;
  }, [
    onQuestionTrigger,
    onVideoEnd,
    teacherMode,
    onTick,
    clip,
    notes,
    onNoteTrigger,
  ]);

  const startPolling = useCallback(() => {
    // Supersede any loop already running: if startPolling is called again
    // without an intervening stopPolling (rapid re-trigger / re-effect), bump
    // the generation so a previously-queued tick bails and cancel its pending
    // frame, so two RAF loops can't run concurrently. (Mirrors stopPolling.)
    pollGenerationRef.current += 1;
    if (rafRef.current !== null) {
      rafWinRef.current.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    // Capture the generation this loop belongs to. If polling is stopped (and the
    // generation bumped) while a tick is queued, the stale callback bails out.
    const generation = pollGenerationRef.current;

    const tick = (timestamp: number) => {
      // Orphaned callback from a superseded loop — stop without rescheduling.
      if (generation !== pollGenerationRef.current) return;

      const player = playerRef.current;
      if (!player) {
        rafRef.current = rafWinRef.current.requestAnimationFrame(tick);
        return;
      }

      // Throttle to ~POLL_INTERVAL_MS to avoid unnecessary 60fps work
      if (timestamp - lastPollRef.current < POLL_INTERVAL_MS) {
        rafRef.current = rafWinRef.current.requestAnimationFrame(tick);
        return;
      }
      lastPollRef.current = timestamp;

      const state = player.getPlayerState();
      const isPlaying = state === YT_PLAYER_STATE.PLAYING;
      if (playheadRef) playheadRef.current = player.getCurrentTime();

      // Clip range: keep the playhead inside it and end the video at its end.
      const clipStart = clipRef.current?.start;
      const clipEnd = clipRef.current?.end;
      if (isPlaying && clipStart && player.getCurrentTime() < clipStart - 1) {
        player.seekTo(clipStart, true);
      }
      if (clipEnd && player.getCurrentTime() < clipEnd - 1) {
        clipEndedRef.current = false;
      }
      if (
        isPlaying &&
        clipEnd &&
        !clipEndedRef.current &&
        player.getCurrentTime() >= clipEnd &&
        (teacherModeRef.current || unansweredRef.current.length === 0)
      ) {
        clipEndedRef.current = true;
        player.pauseVideo();
        onVideoEndRef.current();
        if (!teacherModeRef.current) {
          pollGenerationRef.current += 1;
          rafRef.current = null;
          return;
        }
      }

      if (teacherModeRef.current) {
        onTickRef.current?.(
          player.getCurrentTime(),
          player.getDuration(),
          isPlaying
        );
        rafRef.current = rafWinRef.current.requestAnimationFrame(tick);
        return;
      }

      if (isPlaying && !questionVisibleRef.current) {
        const currentTime = player.getCurrentTime();

        // Anti-skip: if student seeked past allowed time, seek back
        if (!allowSkippingRef.current && currentTime > maxAllowedRef.current) {
          player.seekTo(maxAllowedRef.current, true);
          rafRef.current = rafWinRef.current.requestAnimationFrame(tick);
          return;
        }

        // Question trigger detection
        let triggered = false;
        for (const q of unansweredRef.current) {
          if (
            currentTime >= q.timestamp - 0.5 &&
            !triggeredRef.current.has(q.id)
          ) {
            triggeredRef.current.add(q.id);
            player.pauseVideo();
            onQuestionTriggerRef.current(q);
            triggered = true;
            break;
          }
        }

        // Note stops: only ones the playhead has just reached, so a resume skips earlier notes.
        const noteHandler = onNoteTriggerRef.current;
        if (!triggered && noteHandler) {
          for (const n of notesRef.current ?? []) {
            const key = `note:${n.id}`;
            if (triggeredRef.current.has(key)) continue;
            if (currentTime >= n.timestamp - 0.5) {
              triggeredRef.current.add(key);
              if (currentTime - n.timestamp > 2) continue;
              player.pauseVideo();
              noteHandler(n);
              break;
            }
          }
        }
      }

      rafRef.current = rafWinRef.current.requestAnimationFrame(tick);
    };

    rafRef.current = rafWinRef.current.requestAnimationFrame(tick);
  }, [playheadRef]);

  const stopPolling = useCallback(() => {
    // Bump the generation so any tick already queued for this loop bails out
    // instead of rescheduling itself after cancellation.
    pollGenerationRef.current += 1;
    if (rafRef.current !== null) {
      try {
        rafWinRef.current.cancelAnimationFrame(rafRef.current);
      } catch {
        // A closed popup has nothing left to cancel.
      }
      rafRef.current = null;
    }
  }, []);

  useEffect(() => {
    const videoId = extractYouTubeId(youtubeUrl);
    if (!videoId || !containerRef.current) return;

    let destroyed = false;
    let pendingPlayer: YTPlayer | null = null;
    const readyTimer = window.setTimeout(() => {
      if (!destroyed) setFailed(true);
    }, PLAYER_READY_TIMEOUT_MS);

    // Inside a Present popup the API must run in that window, or the player never hears back.
    const hostWin = containerRef.current.ownerDocument.defaultView ?? window;
    const inPopup = hostWin !== window;
    rafWinRef.current = hostWin;
    const fail = () => {
      if (!destroyed) setFailed(true);
    };
    const load = inPopup
      ? (cb: () => void) => loadYouTubeApiIn(hostWin, cb)
      : (cb: () => void) => loadYouTubeApi(cb, fail);

    load(() => {
      if (destroyed || !containerRef.current) return;

      const divId = `va-player-${Math.random().toString(36).slice(2)}`;
      const div = containerRef.current.ownerDocument.createElement('div');
      div.id = divId;
      containerRef.current.appendChild(div);

      const YT = hostWin.YT;
      if (!YT?.Player) return;
      // Methods like pauseVideo only exist once onReady fires, so playerRef is set there.
      let readyBeforeCreated = false;
      const onReady = () => {
        if (destroyed || !pendingPlayer) return;
        playerRef.current = pendingPlayer;
        window.clearTimeout(readyTimer);
        setFailed(false);
        const pending = seekRequestRef.current;
        if (pending && lastSeekNonceRef.current !== pending.nonce) {
          lastSeekNonceRef.current = pending.nonce;
          pendingPlayer.seekTo(Math.max(0, pending.time), true);
        }
        if (autoPlayRef.current && !pausedRef.current) {
          pendingPlayer.playVideo();
        }
        startPolling();
      };
      pendingPlayer = new YT.Player(inPopup ? div : divId, {
        height: '100%',
        width: '100%',
        videoId,
        playerVars: {
          autoplay: 0,
          controls: 0,
          rel: 0,
          modestbranding: 1,
          fs: 0, // disable fullscreen to prevent skip bypass
          disablekb: 1,
          playsinline: 1,
          // A blank popup has no origin of its own to hand the embed.
          ...(inPopup ? { origin: window.location.origin } : {}),
          ...(startSecondsRef.current
            ? { start: Math.floor(startSecondsRef.current) }
            : {}),
        },
        events: {
          onReady: () => {
            if (pendingPlayer) onReady();
            else readyBeforeCreated = true;
          },
          onError: () => {
            window.clearTimeout(readyTimer);
            fail();
          },
          onStateChange: (event: { data: number }) => {
            if (event.data === YT_PLAYER_STATE.ENDED) {
              // The teacher can seek back after the end, so keep polling.
              if (!teacherModeRef.current) stopPolling();
              // A clip end at the real end already reported it.
              const clipEnd = clipRef.current?.end;
              const duration = playerRef.current?.getDuration() ?? 0;
              const reported =
                clipEndedRef.current && !!clipEnd && clipEnd >= duration - 1;
              if (!reported) onVideoEndRef.current();
            }
          },
        },
      });
      if (readyBeforeCreated) onReady();
    });

    const container = containerRef.current;
    return () => {
      destroyed = true;
      window.clearTimeout(readyTimer);
      stopPolling();
      const owned = playerRef.current ?? pendingPlayer;
      if (owned) {
        try {
          owned.destroy();
        } catch {
          // ignore
        }
      }
      playerRef.current = null;
      if (container) {
        container.innerHTML = '';
      }
    };
  }, [youtubeUrl, startPolling, stopPolling]);

  // Resume polling state when question is dismissed
  useEffect(() => {
    if (paused) {
      playerRef.current?.pauseVideo();
      return;
    }
    if (!questionVisible && playerRef.current) {
      const state = playerRef.current.getPlayerState();
      // Teacher mode also starts from unstarted/cued/ended, since Play is explicit there.
      if (
        state === YT_PLAYER_STATE.PAUSED ||
        (teacherMode &&
          state !== YT_PLAYER_STATE.PLAYING &&
          state !== YT_PLAYER_STATE.BUFFERING)
      ) {
        playerRef.current.playVideo();
      }
    }
  }, [questionVisible, paused, teacherMode]);

  useEffect(() => {
    if (!seekRequest || !playerRef.current) return;
    if (lastSeekNonceRef.current === seekRequest.nonce) return;

    lastSeekNonceRef.current = seekRequest.nonce;
    triggeredRef.current.clear();
    playerRef.current.seekTo(Math.max(0, seekRequest.time), true);

    // Only auto-resume if a question overlay is not currently visible.
    if (!questionVisibleRef.current) {
      playerRef.current.playVideo();
    }
  }, [seekRequest]);

  const badLink = youtubeUrl.trim() !== '' && !extractYouTubeId(youtubeUrl);

  return (
    <div className="relative w-full h-full bg-black">
      <div
        ref={containerRef}
        className="w-full h-full [&>div]:w-full [&>div]:h-full [&_iframe]:w-full [&_iframe]:h-full"
      />
      {(failed || badLink) && (
        <div
          role="alert"
          className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-slate-900 p-6 text-center"
        >
          <p className="text-base font-bold text-white">
            This video won&rsquo;t play here.
          </p>
          {!teacherMode && (
            <>
              <p className="text-sm text-slate-200">Tell your teacher.</p>
              <button
                {...tourAttr('student.video-activity.video-retry')}
                type="button"
                onClick={() => window.location.reload()}
                className="min-h-[44px] rounded-xl bg-white px-6 py-2.5 text-sm font-bold text-slate-900"
              >
                Try again
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
