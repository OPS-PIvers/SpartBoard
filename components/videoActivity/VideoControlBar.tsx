import React from 'react';
import { Captions, Pause, Play } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';

const BUTTON =
  'inline-flex min-h-[44px] items-center gap-2 rounded-lg px-4 text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

const PLAIN =
  'border border-slate-500 text-white hover:bg-slate-700 disabled:border-slate-700 disabled:text-slate-400 disabled:hover:bg-transparent';

export const VideoControlBar: React.FC<{
  playing: boolean;
  disabled: boolean;
  onTogglePlaying: () => void;
  captionsOn: boolean;
  onToggleCaptions?: () => void;
}> = ({ playing, disabled, onTogglePlaying, captionsOn, onToggleCaptions }) => (
  <div className="flex shrink-0 items-center justify-between gap-2 bg-slate-900 px-2 py-1.5">
    <button
      {...tourAttr('student.video-activity.play-toggle')}
      type="button"
      onClick={onTogglePlaying}
      disabled={disabled}
      className={`${BUTTON} ${PLAIN}`}
    >
      {playing ? (
        <Pause className="h-4 w-4" aria-hidden />
      ) : (
        <Play className="h-4 w-4" aria-hidden />
      )}
      {playing ? 'Pause' : 'Play'}
    </button>
    {onToggleCaptions && (
      <button
        {...tourAttr('student.video-activity.captions')}
        type="button"
        onClick={onToggleCaptions}
        disabled={disabled}
        aria-pressed={captionsOn}
        className={`${BUTTON} ${
          captionsOn
            ? 'border border-white bg-white text-slate-900 disabled:border-slate-400 disabled:bg-slate-400'
            : PLAIN
        }`}
      >
        <Captions className="h-4 w-4" aria-hidden />
        Captions
      </button>
    )}
  </div>
);
