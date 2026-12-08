/**
 * Timeline — YouTube IFrame player + custom scrubber for the Video Activity
 * editor.
 *
 * Renders the caller's toolbar (it gets the playhead for "Add at"), the
 * player, then a horizontal track underneath that shows:
 *   - Question and note markers at each timestamp
 *   - The current playhead position
 *
 * The scrubber sits in its own DOM row below the iframe — it does NOT
 * overlay the player — so YouTube's own controls remain reachable and the
 * iframe never fights us for pointer events. Clicking anywhere on the
 * track seeks the player.
 *
 * Player lifecycle is owned here. The component re-instantiates the
 * `YT.Player` whenever `videoId` changes, polls `getCurrentTime()` on a
 * 250ms interval while the player is in PLAYING state, and tears down on
 * unmount. Reuses the shared `loadYouTubeApi` singleton from utils so we
 * don't double-load the IFrame script when MusicWidget is also mounted.
 */

import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import React, {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { StickyNote } from 'lucide-react';
import {
  loadYouTubeApi,
  YT_PLAYER_STATE,
  type YTPlayer,
} from '@/utils/youtube';
import type { VideoActivityNote, VideoActivityQuestion } from '@/types';
import { SectionLabel } from '@/components/common/SectionLabel';
import { formatHms } from '@/utils/videoTimestamp';

/** Lets the editor seek the player and read the playhead from outside the Timeline. */
export interface TimelineHandle {
  seekTo: (seconds: number) => void;
  /** Whole seconds at the playhead; null until the player is ready. */
  getCurrentTime: () => number | null;
}

export interface TimelineProps {
  /** 11-character YouTube video id. Use `extractYouTubeId(url)` to derive. */
  videoId: string;
  /** Existing questions to render as markers on the track. */
  questions: VideoActivityQuestion[];
  /** Note stops, shown as note markers on the track. */
  notes?: VideoActivityNote[];
  /** Called when the teacher clicks a question or note marker, with its id. */
  onSelectQuestion?: (questionId: string) => void;
  /**
   * Called when the teacher drags an existing question marker to a new
   * position on the track. Receives the question id and the new timestamp
   * in seconds (snapped to integer). The parent is responsible for
   * persisting the change (and re-sorting if needed).
   */
  onMarkerDrag?: (questionId: string, newSeconds: number) => void;
  /** Optional id of a question the parent considers "active" (rendered larger). */
  activeQuestionId?: string;
  /**
   * Called whenever the player reports a new total duration (initial onReady
   * and any later state transition). Lifted to the editor so the AI overlay
   * can pass duration as a hard upper bound on Gemini-generated timestamps,
   * which was the root cause of the 2:40 video returning 3:35 timestamps.
   * Fires with 0 while the duration is still unknown.
   */
  onDurationChange?: (seconds: number) => void;
  handleRef?: React.Ref<TimelineHandle>;
  /** Questions still missing a correct answer; their markers show in amber. */
  needsAnswerIds?: ReadonlySet<string>;
  /** The row above the player; gets the playhead in whole seconds for "Add at". */
  renderToolbar?: (playheadSeconds: number) => React.ReactNode;
}

/**
 * Maximum re-attempts for the YT player init when the placeholder div
 * hasn't yet been committed to the DOM. Each retry waits 50ms, so the
 * worst-case wall-clock cost is ~250ms — generous enough for normal
 * mount races but bounded so a permanently-missing element can't pin the
 * effect in a setTimeout/setState loop.
 */
const MAX_PLAYER_INIT_RETRIES = 5;

export const Timeline: React.FC<TimelineProps> = ({
  videoId,
  questions,
  notes,
  onSelectQuestion,
  onMarkerDrag,
  activeQuestionId,
  onDurationChange,
  handleRef,
  needsAnswerIds,
  renderToolbar,
}) => {
  const playerContainerRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayer | null>(null);
  const pollIntervalRef = useRef<number | null>(null);
  const [duration, setDuration] = useState(0);
  const [playhead, setPlayhead] = useState(0);
  const [playerReady, setPlayerReady] = useState(false);
  /** Per-marker drag overlay: id → seconds being previewed. Cleared on pointer-up. */
  const [markerDragSec, setMarkerDragSec] = useState<{
    id: string;
    seconds: number;
  } | null>(null);
  // Each player instance gets a unique DOM id. React's StrictMode mounts
  // effects twice in dev; reusing the same id collides because IFrame API
  // takes ownership of the element by id. Lazy-initialized state (not a
  // ref) so the id is read during render without triggering the
  // refs-during-render lint.
  const [playerElementId] = useState(
    () => `va-timeline-player-${crypto.randomUUID().slice(0, 8)}`
  );
  // Bumped when the player-init effect bails because the placeholder
  // element hasn't been committed yet. Listed in the effect deps so the
  // bump retriggers the same effect cleanly.
  const [initRetryToken, setInitRetryToken] = useState(0);

  const stopPolling = useCallback(() => {
    if (pollIntervalRef.current != null) {
      window.clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
  }, []);

  const startPolling = useCallback(() => {
    stopPolling();
    pollIntervalRef.current = window.setInterval(() => {
      if (playerRef.current) {
        try {
          setPlayhead(playerRef.current.getCurrentTime());
        } catch {
          /* iframe gone — next render handles cleanup */
        }
      }
    }, 250);
  }, [stopPolling]);

  useImperativeHandle(
    handleRef,
    () => ({
      seekTo: (seconds: number) => {
        const player = playerRef.current;
        if (!player) return;
        try {
          player.seekTo(Math.max(0, seconds), true);
          setPlayhead(Math.max(0, seconds));
        } catch {
          /* player teardown */
        }
      },
      getCurrentTime: () => {
        const player = playerRef.current;
        if (!player) return null;
        try {
          return Math.floor(player.getCurrentTime());
        } catch {
          return null;
        }
      },
    }),
    []
  );

  // Reset transient player state when videoId changes — done at render
  // time via the adjust-state-while-rendering pattern to avoid the
  // setState-in-effect anti-pattern.
  const [prevVideoId, setPrevVideoId] = useState(videoId);
  if (prevVideoId !== videoId) {
    setPrevVideoId(videoId);
    setPlayerReady(false);
    setDuration(0);
    setPlayhead(0);
    // Reset the init-retry budget so each new video gets a fresh
    // MAX_PLAYER_INIT_RETRIES window. Without this, a previous video
    // that maxed out its retries would leave `initRetryToken` at the
    // cap, and the very first attempt for the new video would bail
    // immediately — leaving the player stuck on "Loading player…".
    setInitRetryToken(0);
  }

  // (Re)create the player whenever videoId changes.
  useEffect(() => {
    if (!videoId) return;
    // Notify the parent that the previous video's duration no longer
    // applies. Cleared here (in an effect, post-commit) rather than from
    // the render-time reset block above, which would call a parent setter
    // during render — React would warn "Cannot update a component while
    // rendering a different component." The parent's setter (passed in
    // via `onDurationChange`) is a stable useState setter, so adding it
    // to this effect's dep array does not cause the player to re-init on
    // unrelated parent re-renders.
    onDurationChange?.(0);
    let cancelled = false;

    const teardown = () => {
      stopPolling();
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          /* ignore */
        }
        playerRef.current = null;
      }
    };

    loadYouTubeApi(() => {
      if (cancelled || !playerContainerRef.current || !window.YT?.Player) {
        return;
      }
      // Replace any previous instance bound to this container.
      teardown();
      // The target div is rendered in JSX with id=playerElementId; YT.Player
      // takes ownership of it by id and replaces it with an iframe. We don't
      // re-create it here — leaving DOM ownership to React first, then YT —
      // because manual createElement() can race React's reconciliation when
      // the component re-renders.
      if (!document.getElementById(playerElementId)) {
        // JSX hasn't flushed yet on this render. Bumping `initRetryToken`
        // re-triggers this effect on the next tick so we get a second
        // chance once React commits the placeholder div. Without this
        // retry, racing the YT API against React mount could leave the
        // user stuck on the "Loading player…" placeholder forever.
        // Cap the retry count so a permanently-missing placeholder (DOM
        // teardown, exotic mount conditions) can't pin us in a 50ms
        // setTimeout / setState / re-effect storm. After the cap, give up
        // gracefully — the placeholder div renders the "Loading player…"
        // copy as a visible terminal state.
        if (initRetryToken >= MAX_PLAYER_INIT_RETRIES) return;
        window.setTimeout(() => {
          if (!cancelled) setInitRetryToken((n) => n + 1);
        }, 50);
        return;
      }
      playerRef.current = new window.YT.Player(playerElementId, {
        height: '100%',
        width: '100%',
        videoId,
        playerVars: {
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
        },
        events: {
          onReady: () => {
            if (cancelled || !playerRef.current) return;
            try {
              const d = playerRef.current.getDuration();
              setDuration(d);
              if (d > 0) onDurationChange?.(d);
              setPlayhead(playerRef.current.getCurrentTime());
              setPlayerReady(true);
            } catch {
              /* ignore */
            }
          },
          onStateChange: ({ data }: { data: number }) => {
            if (data === YT_PLAYER_STATE.PLAYING) {
              startPolling();
            } else {
              stopPolling();
              // One last sample so the playhead reflects the pause point.
              if (playerRef.current) {
                try {
                  setPlayhead(playerRef.current.getCurrentTime());
                  // Duration may not be known until first play on some videos.
                  const d = playerRef.current.getDuration();
                  if (d > 0) {
                    setDuration(d);
                    onDurationChange?.(d);
                  }
                } catch {
                  /* ignore */
                }
              }
            }
          },
        },
      });
    });

    return () => {
      cancelled = true;
      teardown();
    };
  }, [
    videoId,
    playerElementId,
    startPolling,
    stopPolling,
    initRetryToken,
    onDurationChange,
  ]);

  // Render markers and playhead.
  const safeDuration = duration > 0 ? duration : 1;
  const playheadPct = Math.max(
    0,
    Math.min(100, (playhead / safeDuration) * 100)
  );

  const handleTrackClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!playerRef.current || duration <= 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / rect.width;
    const target = Math.max(0, Math.min(duration, ratio * duration));
    try {
      playerRef.current.seekTo(target, true);
      setPlayhead(target);
    } catch {
      /* ignore */
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      {renderToolbar && (
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          {renderToolbar(Math.floor(playhead))}
        </div>
      )}
      {/* Player shrinks first when the pane is short — YouTube letterboxes inside. */}
      <div
        ref={playerContainerRef}
        className="relative w-full min-h-0 shrink overflow-hidden rounded-xl border border-slate-200 bg-black"
        style={{ aspectRatio: '16 / 9' }}
      >
        <div id={playerElementId} className="w-full h-full" />
        {!playerReady && (
          <div className="absolute inset-0 flex items-center justify-center text-slate-400 text-sm">
            Loading player…
          </div>
        )}
      </div>

      {/* Custom scrubber + question markers + add-at-playhead pill */}
      <div className="space-y-1.5 shrink-0">
        <SectionLabel
          as="div"
          tone="brandRed"
          block={false}
          className="flex items-center justify-between"
        >
          <span>Timeline</span>
          <span>
            {formatHms(playhead)} / {formatHms(duration)}
          </span>
        </SectionLabel>
        <div
          ref={trackRef}
          role="slider"
          {...tourAttr('video-activity.timeline-track')}
          aria-label="Video timeline"
          aria-orientation="horizontal"
          aria-valuemin={0}
          aria-valuemax={Math.floor(duration)}
          aria-valuenow={Math.floor(playhead)}
          aria-valuetext={`${formatHms(playhead)} of ${formatHms(duration)}`}
          tabIndex={0}
          onClick={handleTrackClick}
          onKeyDown={(e) => {
            if (!playerRef.current || duration <= 0) return;
            const step = 5; // 5-second nudge per arrow press
            const bigStep = Math.max(15, Math.floor(duration / 10));
            const seek = (next: number) => {
              const clamped = Math.max(0, Math.min(duration, next));
              playerRef.current?.seekTo(clamped, true);
              setPlayhead(clamped);
              e.preventDefault();
            };
            if (e.key === 'ArrowLeft') seek(playhead - step);
            else if (e.key === 'ArrowRight') seek(playhead + step);
            else if (e.key === 'PageUp') seek(playhead - bigStep);
            else if (e.key === 'PageDown') seek(playhead + bigStep);
            else if (e.key === 'Home') seek(0);
            else if (e.key === 'End') seek(duration);
          }}
          className="relative h-8 rounded-lg bg-slate-200 cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-red-700 focus:ring-offset-2"
        >
          {/* Played-progress fill */}
          <div
            className="absolute inset-y-0 left-0 bg-red-700/25 rounded-lg pointer-events-none"
            style={{ width: `${playheadPct}%` }}
          />

          {/* Question and note markers */}
          {[
            ...questions.map((q) => ({
              id: q.id,
              timestamp: q.timestamp,
              text: q.text,
              isNote: false,
            })),
            ...(notes ?? []).map((n) => ({
              id: n.id,
              timestamp: n.timestamp,
              text: n.text,
              isNote: true,
            })),
          ].map((q) => {
            const previewSec =
              markerDragSec && markerDragSec.id === q.id
                ? markerDragSec.seconds
                : q.timestamp;
            const pct = (previewSec / safeDuration) * 100;
            if (pct < 0 || pct > 100) return null;
            const isActive = q.id === activeQuestionId;
            const isDragging =
              markerDragSec !== null && markerDragSec.id === q.id;
            const amber = !q.isNote && (needsAnswerIds?.has(q.id) ?? false);
            const dot = amber
              ? 'bg-amber-500 ring-amber-200'
              : 'bg-emerald-500 ring-emerald-200';

            const handleMarkerPointerDown = (
              e: React.PointerEvent<HTMLButtonElement>
            ) => {
              e.stopPropagation();
              if (!trackRef.current || duration <= 0 || !onMarkerDrag) {
                // Drag not possible — fall through to plain click on pointer-up.
              }
              const startX = e.clientX;
              const startY = e.clientY;
              const target = e.currentTarget;
              const trackEl = trackRef.current;
              let dragged = false;
              let lastSec = q.timestamp;

              const computeSec = (clientX: number) => {
                // Read the live duration straight off the YT player — its
                // imperative handle is already a ref (`playerRef`), so we
                // sidestep the render-phase ref-sync dance that mirroring
                // the React state would otherwise require. The player is
                // the authoritative source anyway; React state was only a
                // re-render trigger for the surrounding UI.
                const liveDuration = playerRef.current?.getDuration() ?? 0;
                if (!trackEl || liveDuration <= 0) return q.timestamp;
                const rect = trackEl.getBoundingClientRect();
                const ratio = (clientX - rect.left) / rect.width;
                const clamped = Math.max(0, Math.min(1, ratio));
                return Math.round(clamped * liveDuration);
              };

              const onMoveEvt = (ev: PointerEvent) => {
                if (!dragged) {
                  const dx = ev.clientX - startX;
                  const dy = ev.clientY - startY;
                  if (dx * dx + dy * dy < 16) return; // 4px threshold
                  dragged = true;
                }
                if (!onMarkerDrag) return;
                lastSec = computeSec(ev.clientX);
                setMarkerDragSec({ id: q.id, seconds: lastSec });
              };

              const onUpEvt = (ev: PointerEvent) => {
                window.removeEventListener('pointermove', onMoveEvt);
                window.removeEventListener('pointerup', onUpEvt);
                window.removeEventListener('pointercancel', onUpEvt);
                try {
                  target.releasePointerCapture(ev.pointerId);
                } catch {
                  // already released
                }
                if (dragged && onMarkerDrag) {
                  onMarkerDrag(q.id, lastSec);
                  setMarkerDragSec(null);
                  // Seek the player to the new spot so the teacher sees the
                  // video context that matches the new timestamp.
                  if (playerRef.current && duration > 0) {
                    try {
                      playerRef.current.seekTo(lastSec, true);
                      setPlayhead(lastSec);
                    } catch {
                      // player teardown — ignore
                    }
                  }
                } else {
                  // Plain click — select + seek.
                  if (playerRef.current && duration > 0) {
                    try {
                      playerRef.current.seekTo(q.timestamp, true);
                      setPlayhead(q.timestamp);
                    } catch {
                      // ignore
                    }
                  }
                  onSelectQuestion?.(q.id);
                }
              };

              try {
                target.setPointerCapture(e.pointerId);
              } catch {
                // capture not supported — window listeners still work
              }
              window.addEventListener('pointermove', onMoveEvt);
              window.addEventListener('pointerup', onUpEvt);
              window.addEventListener('pointercancel', onUpEvt);
            };

            const label = q.isNote
              ? `Note at ${formatHms(previewSec)}: ${q.text || 'empty'}. Drag to move. Click to select.`
              : `Question at ${formatHms(previewSec)}: ${q.text || 'untitled'}. Drag to move. Click to select.`;
            const title = `${formatHms(previewSec)} ${q.text || (q.isNote ? 'Untitled note' : 'Untitled question')}`;
            if (q.isNote) {
              return (
                <button
                  {...tourFieldAttr(
                    'video-activity.timeline-note-marker',
                    'video-activity',
                    q.id
                  )}
                  key={q.id}
                  type="button"
                  onPointerDown={handleMarkerPointerDown}
                  onClick={(e) => {
                    // Enter or Space; pointer clicks are handled on pointer-up.
                    if (e.detail === 0) onSelectQuestion?.(q.id);
                  }}
                  aria-label={label}
                  title={title}
                  className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex items-center justify-center rounded-md border bg-white text-amber-600 transition-[width,height,box-shadow] touch-none ${
                    isDragging
                      ? 'w-6 h-6 border-amber-500 ring-2 ring-amber-200 cursor-grabbing'
                      : isActive
                        ? 'w-6 h-6 border-amber-500 ring-2 ring-amber-200 cursor-grab'
                        : 'w-5 h-5 border-amber-300 hover:w-6 hover:h-6 cursor-grab'
                  }`}
                  style={{
                    left: `clamp(0.75rem, ${pct}%, calc(100% - 0.75rem))`,
                  }}
                >
                  <StickyNote className="w-3.5 h-3.5" aria-hidden />
                </button>
              );
            }
            return (
              <button
                {...tourFieldAttr(
                  'video-activity.timeline-marker',
                  'video-activity',
                  q.id
                )}
                key={q.id}
                type="button"
                onPointerDown={handleMarkerPointerDown}
                onClick={(e) => {
                  // Enter or Space; pointer clicks are handled on pointer-up.
                  if (e.detail === 0) onSelectQuestion?.(q.id);
                }}
                aria-label={label}
                title={title}
                className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 rounded-full transition-[width,height,box-shadow,background-color] touch-none ${dot} ${
                  isDragging
                    ? `w-4 h-4 ring-2 cursor-grabbing ${amber ? '' : 'bg-emerald-600 ring-emerald-300'}`
                    : isActive
                      ? 'w-4 h-4 ring-2 cursor-grab'
                      : 'w-3 h-3 hover:w-4 hover:h-4 cursor-grab'
                }`}
                style={{ left: `${pct}%` }}
              />
            );
          })}

          {/* Playhead indicator */}
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-red-700 pointer-events-none"
            style={{ left: `${playheadPct}%` }}
          />
        </div>

        <p className="text-xxs text-slate-500">
          Drag a marker to change its time.
        </p>
      </div>
    </div>
  );
};
