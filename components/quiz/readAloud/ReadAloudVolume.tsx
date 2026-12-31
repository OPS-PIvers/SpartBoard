import React from 'react';
import { useTranslation } from 'react-i18next';
import { Volume1, Volume2, VolumeX } from 'lucide-react';
import { tourAttr } from '@/config/tourAnchors';
import { setStudentVolume, useStudentVolume } from '@/utils/studentAudioVolume';

export const ReadAloudVolume: React.FC<{ shrinks?: boolean }> = ({
  shrinks = false,
}) => {
  const { t } = useTranslation();
  const { level, muted } = useStudentVolume();
  const silent = muted || level === 0;
  const percent = Math.round((silent ? 0 : level) * 100);
  const Icon = silent ? VolumeX : level < 0.5 ? Volume1 : Volume2;
  const toggleLabel = silent
    ? t('quizReadAloud.unmute', 'Unmute')
    : t('quizReadAloud.mute', 'Mute');

  return (
    <div
      className={`inline-flex min-h-11 items-center gap-1 rounded-2xl border-2 border-slate-200 bg-white ${
        shrinks
          ? 'min-w-0 max-w-39 grow basis-26 pr-2 sm:max-w-none sm:grow-0 sm:basis-auto sm:pr-3'
          : 'pr-3'
      }`}
    >
      <button
        {...tourAttr('student.quiz.read-aloud-mute')}
        type="button"
        aria-label={toggleLabel}
        title={toggleLabel}
        onClick={() =>
          silent
            ? setStudentVolume({ muted: false, level: level || 1 })
            : setStudentVolume({ muted: true })
        }
        className="touch-target-expand inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-600 transition-colors hover:text-brand-blue-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/60"
      >
        <Icon className="h-5 w-5" aria-hidden />
      </button>
      <input
        {...tourAttr('student.quiz.read-aloud-volume')}
        type="range"
        min={0}
        max={100}
        step={5}
        value={percent}
        aria-label={t('quizReadAloud.volume', 'Volume')}
        aria-valuetext={`${percent}%`}
        onChange={(e) =>
          setStudentVolume({ level: Number(e.target.value) / 100 })
        }
        className={`h-1.5 cursor-pointer accent-brand-blue-primary sm:w-28 ${shrinks ? 'w-full min-w-0' : 'w-24'}`}
      />
    </div>
  );
};
