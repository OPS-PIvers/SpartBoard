import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { ImageOff, ZoomIn } from 'lucide-react';
import { ImageLightbox } from '@/components/common/ImageLightbox';
import { plainMathText } from '@/utils/promptMath';
import { tourAttr } from '@/config/tourAnchors';
import {
  IMAGE_AUTO_RETRIES,
  IMAGE_RETRY_DELAY_MS,
  StimulusErrorCard,
} from './QuizStimulusView';

/** Tile: picture across the top of a word-bank chip. Row: beside an answer row. Compact: smaller row for placed items and terms. */
export type AnswerImageLayout = 'tile' | 'row' | 'compact';

const SIZE: Record<AnswerImageLayout, string> = {
  tile: 'w-full h-32 sm:h-48',
  row: 'h-24 w-32 sm:h-32 sm:w-44',
  compact: 'h-16 w-20 sm:h-24 sm:w-32',
};

interface ReloadState {
  nonce: number;
  reportFailed: (src: string) => void;
}

const AnswerImageReloadContext = createContext<ReloadState | null>(null);

/** Wraps a question's answers and shows one Reload card when any answer picture fails. */
export const AnswerImageReloadArea: React.FC<{
  light: boolean;
  /** A new value (the question id) clears the card without remounting the answers. */
  resetKey?: string;
  children: React.ReactNode;
}> = ({ light, resetKey, children }) => {
  const [nonce, setNonce] = useState(0);
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  const [prevResetKey, setPrevResetKey] = useState(resetKey);
  if (prevResetKey !== resetKey) {
    setPrevResetKey(resetKey);
    setFailed(new Set());
  }
  const reportFailed = useCallback(
    (src: string) =>
      setFailed((prev) => (prev.has(src) ? prev : new Set(prev).add(src))),
    []
  );
  const value = useMemo(() => ({ nonce, reportFailed }), [nonce, reportFailed]);
  return (
    <AnswerImageReloadContext.Provider value={value}>
      {failed.size > 0 && (
        <div className="mb-3">
          <StimulusErrorCard
            light={light}
            message={
              failed.size === 1
                ? "A picture didn't load. You can keep answering."
                : `${failed.size} pictures didn't load. You can keep answering.`
            }
            anchor={tourAttr('student.quiz.picture-retry')}
            onRetry={() => {
              setFailed(new Set());
              setNonce((n) => n + 1);
            }}
          />
        </div>
      )}
      {children}
    </AnswerImageReloadContext.Provider>
  );
};

/** Picture on an answer; the text names it, and chips must not start a native image drag. */
export const AnswerImage: React.FC<{
  src: string;
  layout?: AnswerImageLayout;
}> = ({ src, layout = 'row' }) => {
  const reload = useContext(AnswerImageReloadContext);
  const nonce = reload?.nonce ?? 0;
  const [errors, setErrors] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [prev, setPrev] = useState({ src, nonce });
  if (prev.src !== src || prev.nonce !== nonce) {
    setPrev({ src, nonce });
    setErrors(0);
    setAttempt(0);
  }
  const failed = errors > IMAGE_AUTO_RETRIES;
  const waiting = errors > attempt && !failed;

  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(
      () => setAttempt(errors),
      IMAGE_RETRY_DELAY_MS * errors
    );
    return () => window.clearTimeout(timer);
  }, [waiting, errors]);

  if (failed || waiting) {
    return (
      <span
        aria-hidden="true"
        data-testid={failed ? 'answer-image-failed' : 'answer-image-retrying'}
        className={`inline-flex items-center justify-center rounded-lg bg-slate-100 text-slate-400 shrink-0 pointer-events-none ${SIZE[layout]}`}
      >
        {failed && <ImageOff className="h-6 w-6" aria-hidden="true" />}
      </span>
    );
  }
  return (
    <img
      key={`${nonce}-${attempt}`}
      src={src}
      alt=""
      draggable={false}
      className={`rounded-lg object-contain bg-white shrink-0 pointer-events-none ${SIZE[layout]}`}
      onError={() => {
        const next = errors + 1;
        setErrors(next);
        if (next > IMAGE_AUTO_RETRIES) reload?.reportFailed(src);
      }}
    />
  );
};

/** An answer's text, with its picture when it has one; `pictureOnly` shows the picture and speaks the label. */
export const AnswerLabel: React.FC<{
  label: React.ReactNode;
  image?: string;
  layout?: AnswerImageLayout;
  pictureOnly?: boolean;
}> = ({ label, image, layout = 'row', pictureOnly = false }) =>
  !image ? (
    <>{label}</>
  ) : pictureOnly ? (
    <span
      className={
        layout === 'tile' ? 'flex w-full flex-col' : 'flex items-center'
      }
    >
      <AnswerImage src={image} layout={layout} />
      <span className="sr-only">{label}</span>
    </span>
  ) : layout === 'tile' ? (
    <span className="flex w-full flex-col gap-2">
      <AnswerImage src={image} layout="tile" />
      <span className="min-w-0 text-center wrap-break-word">{label}</span>
    </span>
  ) : (
    <span
      className={
        layout === 'compact'
          ? 'flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-3'
          : 'flex items-center gap-3'
      }
    >
      <AnswerImage src={image} layout={layout} />
      <span className="min-w-0 wrap-break-word">{label}</span>
    </span>
  );

/** Word-bank chip width when its answer has a picture. */
export const ANSWER_TILE_WIDTH = 'w-36 sm:w-52';

/** Opens an answer's picture full screen; sits beside or over the answer, never inside its button. */
export const AnswerImageZoomButton: React.FC<{
  src: string;
  label: string;
  className?: string;
}> = ({ src, label: raw, className = '' }) => {
  const label = plainMathText(raw);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        {...tourAttr('student.quiz.picture-enlarge')}
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        onPointerDown={(e) => e.stopPropagation()}
        aria-label={`Enlarge picture: ${label}`}
        title="Enlarge picture"
        className={`touch-target-expand inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-slate-300 bg-white/95 text-slate-700 shadow-xs transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue-primary ${className}`}
      >
        <ZoomIn className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && (
        <ImageLightbox
          src={src}
          alt={label}
          caption={label}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
};

/** A picture that is not part of a button (a Matching term): tapping it enlarges it. */
export const ZoomableAnswerImage: React.FC<{
  src: string;
  label: string;
  layout?: AnswerImageLayout;
}> = ({ src, label, layout = 'row' }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        {...tourAttr('student.quiz.picture-enlarge')}
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Enlarge picture: ${label}`}
        title="Enlarge picture"
        className="relative shrink-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-blue-primary"
      >
        <AnswerImage src={src} layout={layout} />
        <span className="absolute right-1.5 top-1.5 inline-flex h-7 w-7 items-center justify-center rounded-full border border-slate-300 bg-white/95 text-slate-700 shadow-xs">
          <ZoomIn className="h-4 w-4" aria-hidden="true" />
        </span>
      </button>
      {open && (
        <ImageLightbox
          src={src}
          alt={label}
          caption={label}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
};
