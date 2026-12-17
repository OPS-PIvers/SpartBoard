import React, { useCallback, useEffect, useEffectEvent, useState } from 'react';
import { useWindowSize } from '@/hooks/useWindowSize';
import {
  buildBackgroundVideoSrc,
  getBackgroundVideoFrame,
  loadYouTubeApi,
  YT_PLAYER_STATE,
} from '@/utils/youtube';

interface BoardBackgroundVideoProps {
  videoId: string;
  ref: React.Ref<HTMLIFrameElement>;
  /** Called when the player restarts muted on the plain YouTube loop. */
  onFallback?: () => void;
  /** Enlarges the player on small screens so YouTube sends 1080p. */
  sharp?: boolean;
}

/** How long the player may take to connect before the plain YouTube loop takes over. */
const PLAYER_READY_TIMEOUT_MS = 15_000;

/** Full-viewport ambient YouTube background that loops by seeking, so quality holds. */
export const BoardBackgroundVideo: React.FC<BoardBackgroundVideoProps> = ({
  videoId,
  ref,
  onFallback,
  sharp = true,
}) => {
  const [iframe, setIframe] = useState<HTMLIFrameElement | null>(null);
  const [apiFailed, setApiFailed] = useState(false);
  const viewport = useWindowSize();
  const frame = getBackgroundVideoFrame(
    viewport.width,
    viewport.height,
    window.devicePixelRatio,
    sharp ? undefined : 0
  );

  const fallBack = useEffectEvent(() => {
    setApiFailed(true);
    onFallback?.();
  });

  useEffect(() => {
    if (!iframe || apiFailed) return;
    let cancelled = false;
    const readyTimer = window.setTimeout(() => {
      if (!cancelled) fallBack();
    }, PLAYER_READY_TIMEOUT_MS);
    loadYouTubeApi(
      () => {
        if (cancelled || !window.YT) return;
        const player = new window.YT.Player(iframe, {
          events: {
            onReady: () => window.clearTimeout(readyTimer),
            onStateChange: (event) => {
              if (cancelled || event.data !== YT_PLAYER_STATE.ENDED) return;
              player.seekTo(0, true);
              player.playVideo();
            },
          },
        });
      },
      () => {
        window.clearTimeout(readyTimer);
        if (!cancelled) fallBack();
      }
    );
    // No destroy(): it removes the iframe React owns. The key below retires it instead.
    return () => {
      cancelled = true;
      window.clearTimeout(readyTimer);
    };
  }, [iframe, apiFailed]);

  const setRefs = useCallback(
    (node: HTMLIFrameElement | null) => {
      setIframe(node);
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    },
    [ref]
  );

  return (
    <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none bg-black">
      <iframe
        key={`${videoId}-${apiFailed ? 'playlist' : 'seek'}`}
        ref={setRefs}
        src={buildBackgroundVideoSrc(
          videoId,
          window.location.origin,
          apiFailed
        )}
        className="absolute top-1/2 left-1/2 pointer-events-none opacity-80"
        style={{
          width: frame.width,
          height: frame.height,
          transform: `translate(-50%, -50%) scale(${frame.scale})`,
        }}
        allow="autoplay; encrypted-media"
        title="Ambient background video"
      />
    </div>
  );
};
