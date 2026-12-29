import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Square, Volume2 } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import {
  resolveReadAloudUrl,
  synthesizeQuizAudio,
} from '@/utils/quizReadAloudApi';
import { Spinner } from '@/components/common/Spinner';

type State = 'idle' | 'loading' | 'playing' | 'error';

let previewAudio: HTMLAudioElement | null = null;
let releaseCurrentSample: (() => void) | null = null;
const previewAudioEl = (): HTMLAudioElement | null => {
  if (typeof Audio === 'undefined') return null;
  previewAudio ??= new Audio();
  return previewAudio;
};

export const ReadAloudPreviewButton: React.FC<{
  language: string;
  voice?: string;
  label?: string;
  className?: string;
  anchor?: TourAnchorAttrs;
}> = ({ language, voice, label, className = '', anchor }) => {
  const { t } = useTranslation();
  const [state, setState] = useState<State>('idle');
  const seqRef = useRef(0);

  const release = useCallback(() => {
    seqRef.current += 1;
    setState('idle');
  }, []);

  useEffect(
    () => () => {
      seqRef.current += 1;
      if (releaseCurrentSample !== release) return;
      releaseCurrentSample = null;
      previewAudio?.pause();
    },
    [release]
  );

  const stop = () => {
    seqRef.current += 1;
    previewAudio?.pause();
    setState('idle');
  };

  const play = async () => {
    if (releaseCurrentSample !== release) {
      releaseCurrentSample?.();
      previewAudio?.pause();
      releaseCurrentSample = release;
    }
    const seq = ++seqRef.current;
    setState('loading');
    try {
      const res = await synthesizeQuizAudio({
        mode: 'preview',
        language,
        ...(voice ? { voice } : {}),
      });
      const url = await resolveReadAloudUrl(res.path);
      const audio = previewAudioEl();
      if (seq !== seqRef.current || !audio) return;
      audio.src = url;
      audio.onended = () => {
        if (seq === seqRef.current) setState('idle');
      };
      await audio.play();
      if (seq === seqRef.current) setState('playing');
    } catch (err) {
      console.warn('[ReadAloudPreviewButton] preview failed', err);
      if (seq === seqRef.current) setState('error');
    }
  };

  const text = label ?? t('quizReadAloud.previewVoice', 'Preview voice');
  const active = state === 'loading' || state === 'playing';
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <button
        type="button"
        onClick={active ? stop : () => void play()}
        aria-pressed={state === 'playing'}
        aria-busy={state === 'loading'}
        {...anchor}
        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/40 ${
          active
            ? 'border-brand-blue-primary bg-brand-blue-lighter text-brand-blue-primary'
            : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400'
        }`}
      >
        {state === 'loading' ? (
          <Spinner size="xs" className="motion-reduce:animate-none" />
        ) : state === 'playing' ? (
          <Square className="h-3 w-3 fill-current" aria-hidden />
        ) : (
          <Volume2 className="h-3.5 w-3.5" aria-hidden />
        )}
        {active ? t('quizReadAloud.stop', 'Stop') : text}
      </button>
      {state === 'error' && (
        <span role="status" className="text-xs text-brand-red-primary">
          {t(
            'quizReadAloud.unavailable',
            "Read-aloud isn't available right now."
          )}
        </span>
      )}
    </span>
  );
};
