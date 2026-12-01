import { tourAttr } from '@/config/tourAnchors';
import React, { useRef, useState, useEffect } from 'react';
import { Play, Pause, Volume2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { GuidedLearningPublicStep } from '@/types';
import {
  chromeSurface,
  chromeBody,
  focusRing,
} from '@/components/common/lightChrome';

interface Props {
  step: GuidedLearningPublicStep;
  autoPlay?: boolean;
  onEnded?: () => void;
  /** Pauses playback while set, and resumes what it paused when cleared. */
  paused?: boolean;
  onError?: () => void;
}

export const AudioInteraction: React.FC<Props> = ({
  step,
  autoPlay,
  onEnded,
  paused = false,
  onError,
}) => {
  const { t } = useTranslation();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => {
    if (autoPlay && audioRef.current) {
      void audioRef.current.play().catch(() => {
        /* autoplay blocked; user can press play */
      });
    }
  }, [autoPlay]);

  // Pausing the element is external-system sync; only a clip this paused resumes.
  const heldPlayingRef = useRef(false);
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    if (paused) {
      heldPlayingRef.current = heldPlayingRef.current || !el.paused;
      el.pause();
    } else if (heldPlayingRef.current) {
      heldPlayingRef.current = false;
      void el.play().catch(() => {
        /* resume blocked; user can press play */
      });
    }
  }, [paused]);

  const togglePlay = () => {
    if (!audioRef.current) return;
    if (playing) {
      audioRef.current.pause();
    } else {
      void audioRef.current.play().catch(() => {
        /* autoplay blocked; user can press play */
      });
    }
  };

  const formatTime = (s: number) => {
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${m}:${sec.toString().padStart(2, '0')}`;
  };

  if (!step.audioUrl) return null;

  return (
    <div
      className="w-full h-full flex items-center justify-center"
      style={{ padding: 'min(16px, 4cqmin)' }}
    >
      <div
        className={`${chromeSurface} rounded-2xl w-full`}
        style={{ maxWidth: 'min(320px, 80cqw)', padding: 'min(20px, 5cqmin)' }}
      >
        <audio
          ref={audioRef}
          src={step.audioUrl}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            onEnded?.();
          }}
          onError={onError}
          onTimeUpdate={(e) => setProgress(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        />
        <div
          className="flex items-center"
          style={{
            gap: 'min(12px, 3cqmin)',
            marginBottom: 'min(12px, 3cqmin)',
          }}
        >
          <div
            className="rounded-full bg-brand-blue-primary flex items-center justify-center shrink-0"
            style={{
              width: 'min(40px, 10cqmin)',
              height: 'min(40px, 10cqmin)',
            }}
          >
            <Volume2
              className="text-white"
              style={{
                width: 'min(20px, 5cqmin)',
                height: 'min(20px, 5cqmin)',
              }}
            />
          </div>
          <div className="flex-1 min-w-0">
            <p
              className="text-slate-900 font-bold truncate"
              style={{
                fontSize:
                  'calc(min(14px, 3.5cqmin) * var(--widget-text-scale, 1))',
              }}
            >
              {step.label ?? t('glPlayer.audio')}
            </p>
            {step.text && (
              <p
                className={`${chromeBody} font-medium truncate`}
                style={{
                  fontSize:
                    'calc(min(11px, 2.8cqmin) * var(--widget-text-scale, 1))',
                }}
              >
                {step.text}
              </p>
            )}
          </div>
          <button
            {...tourAttr('gl-player.audio-play')}
            onClick={togglePlay}
            className={`rounded-full bg-brand-blue-primary hover:bg-brand-blue-dark flex items-center justify-center shrink-0 transition-all active:scale-90 ${focusRing}`}
            style={{ width: 'min(36px, 9cqmin)', height: 'min(36px, 9cqmin)' }}
            aria-label={playing ? t('glPlayer.pause') : t('glPlayer.play')}
          >
            {playing ? (
              <Pause
                className="text-white"
                style={{
                  width: 'min(16px, 4cqmin)',
                  height: 'min(16px, 4cqmin)',
                }}
              />
            ) : (
              <Play
                className="text-white"
                style={{
                  width: 'min(16px, 4cqmin)',
                  height: 'min(16px, 4cqmin)',
                  marginLeft: 'min(2px, 0.5cqmin)',
                }}
              />
            )}
          </button>
        </div>
        {/* Progress bar */}
        <div
          className="relative bg-slate-200 rounded-full overflow-hidden"
          style={{ height: 'min(6px, 1.5cqmin)' }}
        >
          <div
            className="absolute left-0 top-0 h-full bg-brand-blue-primary rounded-full transition-all"
            style={{
              width: duration > 0 ? `${(progress / duration) * 100}%` : '0%',
            }}
          />
        </div>
        <div
          className="flex justify-between text-slate-500 font-mono mt-1"
          style={{
            fontSize: 'calc(min(10px, 2.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          <span>{formatTime(progress)}</span>
          <span>{formatTime(duration)}</span>
        </div>
      </div>
    </div>
  );
};
