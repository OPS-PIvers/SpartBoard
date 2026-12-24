import { tourAttr } from '@/config/tourAnchors';
import React, {
  useEffect,
  useEffectEvent,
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
import { useCaptionsPreference } from '@/hooks/useCaptionsPreference';
import { VideoControlBar } from './VideoControlBar';

const PLAYER_READY_TIMEOUT_MS = 15000;

interface VideoPlayerProps {
  youtubeUrl: string;
  questions: VideoActivityPublicQuestion[];
  answeredQuestionIds: Set<string>;
  onQuestionTrigger: (question: VideoActivityPublicQuestion) => void;
  onVideoEnd: () => void;
  questionVisible: boolean;
  allowSkipping: boolean;
  autoPlay: boolean;
  seekRequest?: { time: number; nonce: number } | null;
  playheadRef?: React.MutableRefObject<number>;
  paused?: boolean;
  teacherMode?: boolean;
  onTick?: (seconds: number, durationSeconds: number, playing: boolean) => void;
  startSeconds?: number;
  clip?: { start?: number; end?: number };
  notes?: VideoActivityNote[];
  onNoteTrigger?: (note: VideoActivityNote) => void;
  onCaptionsAvailable?: (available: boolean) => void;
}

interface CaptionTrack {
  languageCode?: string;
}

function captionTrackOf(player: YTPlayer): CaptionTrack | null {
  try {
    const track = player.getOption?.('captions', 'track') as
      CaptionTrack | undefined;
    if (track?.languageCode) return track;
    const list = player.getOption?.('captions', 'tracklist') as
      CaptionTrack[] | undefined;
    return list?.find((entry) => entry.languageCode) ?? null;
  } catch {
    return null;
  }
}

const SEEK_TOLERANCE_SECONDS = 0.75;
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
  onCaptionsAvailable,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const { captionsOn, toggleCaptions } = useCaptionsPreference();
  const [captionTrack, setCaptionTrack] = useState<CaptionTrack | null>(null);
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [finished, setFinished] = useState(false);
  const [failed, setFailed] = useState(false);
  const playerRef = useRef<YTPlayer | null>(null);
  const rafRef = useRef<number | null>(null);
  const rafWinRef = useRef<Window>(window);
  const lastPollRef = useRef<number>(0);
  const triggeredRef = useRef<Set<string>>(new Set());
  const lastSeekNonceRef = useRef<number | null>(seekRequest?.nonce ?? null);
  const pollGenerationRef = useRef(0);

  const maxAllowedTime = React.useMemo(() => {
    const sortedUnanswered = questions
      .filter((q) => !answeredQuestionIds.has(q.id))
      .sort((a, b) => a.timestamp - b.timestamp);
    const nextUnanswered = sortedUnanswered[0];
    if (nextUnanswered) {
      return nextUnanswered.timestamp + SEEK_TOLERANCE_SECONDS;
    }
    if (questions.length === 0) return Infinity;
    const maxAnswered = Math.max(
      ...questions
        .filter((q) => answeredQuestionIds.has(q.id))
        .map((q) => q.timestamp)
    );
    return maxAnswered + SEEK_TOLERANCE_SECONDS;
  }, [answeredQuestionIds, questions]);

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

  const reportCaptions = useEffectEvent((available: boolean) =>
    onCaptionsAvailable?.(available)
  );

  const startPolling = useCallback(() => {
    pollGenerationRef.current += 1;
    if (rafRef.current !== null) {
      rafWinRef.current.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const generation = pollGenerationRef.current;

    const tick = (timestamp: number) => {
      if (generation !== pollGenerationRef.current) return;

      const player = playerRef.current;
      if (!player) {
        rafRef.current = rafWinRef.current.requestAnimationFrame(tick);
        return;
      }

      if (timestamp - lastPollRef.current < POLL_INTERVAL_MS) {
        rafRef.current = rafWinRef.current.requestAnimationFrame(tick);
        return;
      }
      lastPollRef.current = timestamp;

      const state = player.getPlayerState();
      const isPlaying = state === YT_PLAYER_STATE.PLAYING;
      if (playheadRef) playheadRef.current = player.getCurrentTime();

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
        setFinished(true);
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

        if (!allowSkippingRef.current && currentTime > maxAllowedRef.current) {
          player.seekTo(maxAllowedRef.current, true);
          rafRef.current = rafWinRef.current.requestAnimationFrame(tick);
          return;
        }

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
      let readyBeforeCreated = false;
      const onReady = () => {
        if (destroyed || !pendingPlayer) return;
        playerRef.current = pendingPlayer;
        window.clearTimeout(readyTimer);
        setFailed(false);
        setReady(true);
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
          onApiChange: () => {
            const player = playerRef.current ?? pendingPlayer;
            if (destroyed || !player) return;
            const track = captionTrackOf(player);
            if (track) setCaptionTrack((known) => known ?? track);
          },
          onError: () => {
            window.clearTimeout(readyTimer);
            fail();
          },
          onStateChange: (event: { data: number }) => {
            if (destroyed) return;
            setPlaying(
              event.data === YT_PLAYER_STATE.PLAYING ||
                event.data === YT_PLAYER_STATE.BUFFERING
            );
            if (event.data === YT_PLAYER_STATE.ENDED) setFinished(true);
            if (event.data === YT_PLAYER_STATE.PLAYING) setFinished(false);
            if (event.data === YT_PLAYER_STATE.ENDED) {
              if (!teacherModeRef.current) stopPolling();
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
      setReady(false);
      setPlaying(false);
      setFinished(false);
      setCaptionTrack(null);
      if (container) {
        container.innerHTML = '';
      }
    };
  }, [youtubeUrl, startPolling, stopPolling]);

  useEffect(() => {
    if (paused) {
      playerRef.current?.pauseVideo();
      return;
    }
    if (!questionVisible && playerRef.current) {
      const state = playerRef.current.getPlayerState();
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

    if (!questionVisibleRef.current) {
      playerRef.current.playVideo();
    }
  }, [seekRequest]);

  useEffect(() => {
    reportCaptions(captionTrack !== null);
    if (!captionTrack) return;
    playerRef.current?.setOption?.(
      'captions',
      'track',
      captionsOn ? captionTrack : {}
    );
  }, [captionTrack, captionsOn]);

  const togglePlaying = () => {
    if (playing) playerRef.current?.pauseVideo();
    else playerRef.current?.playVideo();
  };

  const badLink = youtubeUrl.trim() !== '' && !extractYouTubeId(youtubeUrl);

  return (
    <div className="relative flex h-full w-full flex-col bg-black">
      <div
        ref={containerRef}
        className="min-h-0 w-full flex-1 [&>div]:w-full [&>div]:h-full [&_iframe]:w-full [&_iframe]:h-full"
      />
      {!teacherMode && (
        <VideoControlBar
          playing={playing}
          disabled={!ready || finished || questionVisible || paused}
          onTogglePlaying={togglePlaying}
          captionsOn={captionsOn}
          onToggleCaptions={captionTrack ? toggleCaptions : undefined}
        />
      )}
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
