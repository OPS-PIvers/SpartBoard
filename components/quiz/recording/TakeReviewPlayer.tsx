import { Button } from '@/components/common/Button';
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pause, Play } from 'lucide-react';
import { formatClock } from './formatClock';

export const TakeReviewPlayer: React.FC<{
  src: string;
  durationMs: number;
  light?: boolean;
  autoPlay?: boolean;
  seekToMs?: number;
  seekNonce?: number;
}> = ({
  src,
  durationMs,
  light = true,
  autoPlay = false,
  seekToMs = 0,
  seekNonce = 0,
}) => {
  const { t } = useTranslation();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [measuredMs, setMeasuredMs] = useState(0);
  const totalMs = Math.max(
    Number.isFinite(durationMs) && durationMs > 0 ? durationMs : measuredMs,
    1
  );
  const pct = Math.min(100, Math.round((elapsedMs / totalMs) * 100));

  useEffect(() => {
    if (!autoPlay) return;
    void Promise.resolve(audioRef.current?.play()).catch(() => undefined);
  }, [autoPlay, src]);

  const handledSeekNonceRef = useRef(0);

  useEffect(() => {
    if (!seekNonce || handledSeekNonceRef.current === seekNonce) return;
    handledSeekNonceRef.current = seekNonce;
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, seekToMs) / 1000;
    void Promise.resolve(el.play()).catch(() => undefined);
  }, [seekNonce, seekToMs]);

  const toggle = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) void el.play();
    else el.pause();
  };

  const shellCls = light
    ? 'border-slate-200 bg-white'
    : 'border-slate-700 bg-slate-800/60';
  const trackCls = light ? 'bg-slate-200' : 'bg-slate-700';
  const timeCls = light ? 'text-slate-600' : 'text-slate-300';

  return (
    <div
      className={`mt-3 flex items-center gap-3 rounded-2xl border px-3 py-2 ${shellCls}`}
    >
      {/* Hidden native element: playback engine only, no browser chrome. */}
      <audio
        ref={audioRef}
        src={src}
        className="hidden"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setElapsedMs(totalMs);
        }}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setMeasuredMs(d * 1000);
        }}
        onTimeUpdate={(e) => setElapsedMs(e.currentTarget.currentTime * 1000)}
      />
      <Button
        // no-tour-anchor: also the teacher's narration player in the Guided Learning studio
        type="button"
        onClick={toggle}
        aria-label={
          playing
            ? t('quizMediaResponse.capture.pausePlayback')
            : t('quizMediaResponse.capture.playPlayback')
        }
        size="icon"
        shape="pill"
        className="h-10 w-10 shrink-0"
      >
        {playing ? (
          <Pause aria-hidden className="h-4 w-4" />
        ) : (
          <Play aria-hidden className="h-4 w-4" />
        )}
      </Button>
      <div
        role="progressbar"
        aria-label={t('quizMediaResponse.capture.playbackPosition')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-valuetext={t('quizMediaResponse.capture.playbackValueText', {
          elapsed: formatClock(elapsedMs / 1000),
          total: formatClock(totalMs / 1000),
        })}
        className={`h-2 flex-1 overflow-hidden rounded-full ${trackCls}`}
      >
        <div
          className="h-full rounded-full bg-brand-blue-primary motion-safe:transition-[width] motion-safe:duration-150"
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className={`font-mono text-xs tabular-nums ${timeCls}`}>
        {formatClock(elapsedMs / 1000)} / {formatClock(totalMs / 1000)}
      </span>
    </div>
  );
};
