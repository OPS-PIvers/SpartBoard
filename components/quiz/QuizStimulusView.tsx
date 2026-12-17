/**
 * Stimulus renderers for the quiz student app, teacher monitor, preview,
 * and post-submit review.
 *
 * House idiom: media elements are keyed by STIMULUS id, never by question
 * id, so a stimulus shared across consecutive questions does not remount
 * (and audio/video does not restart) as the student advances within its
 * question set (see GuidedLearningPlayer's unkeyed-media precedent).
 *
 * `cqScaled`: set only by callers mounted inside a widget's own container-
 * query scope (the `quiz` monitor and preview views). Left unset (default
 * false) by every other consumer — the full-page `/quiz` student route
 * (`QuizStudentApp.tsx`), the teacher grading UI (`FreeResponseGrader.tsx`),
 * and the Present paced-answering view (`PresentPacedAnswering.tsx`, which
 * mounts into a `window.open()` popup document via `components/common/PresentWindow.tsx`) —
 * none of which sits inside a `container-type: size` ancestor. `cqmin`
 * would compute to zero there, so those three keep the fixed Tailwind sizing.
 */
import React, {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  FileText,
  Loader2,
  Paperclip,
  RefreshCw,
} from 'lucide-react';
import type {
  PDFDocumentLoadingTask,
  PDFPageProxy,
  RenderTask,
} from 'pdfjs-dist';
import type { QuizCalculatorKind, QuizStimulus } from '@/types';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import {
  CALCULATOR_KINDS,
  desmosCalculatorUrl,
  drivePreviewUrl,
  driveMediaUrl,
  drivePdfExportUrl,
  stimulusDocFileId,
  stimulusMediaUrl,
} from '@/utils/quizStimuli';
import { convertToEmbedUrl } from '@/utils/urlHelpers';
import { parseWordBank, wordBankColumns } from '@/utils/quizWordBank';
import { WordBankFillContext } from './wordBankFill';
import { chunkReadAloudText } from '@/utils/quizReadAloudApi';
import { ReadAloudButton } from './readAloud/ReadAloudButton';
import type { ReadAloudStatus } from './readAloud/useQuizReadAloud';
import { READ_ALOUD_HIGHLIGHT_CLASS } from './readAloud/readAloudHighlight';
import { StimulusZoomBar } from './StimulusZoomBar';
import {
  LINE_READER_TARGET_ATTR,
  LineReader,
  LineReaderToggle,
} from './LineReader';
import {
  ANNOTATE_ROOT_ATTR,
  ANNOTATE_ROOT_READY_EVENT,
} from '@/utils/stimulusAnnotations';
import { useStimulusZoom } from './useStimulusZoom';
import { panelImageFit } from '@/utils/quizStimulusPanel';
import {
  YT_PLAYER_STATE,
  extractYouTubeId,
  loadYouTubeApi,
  type YTPlayer,
} from '@/utils/youtube';
import { tourAttr } from '@/config/tourAnchors';

/** Read-aloud controls for an image/pdf stimulus with reviewed text (plan §6.2). */
export interface StimulusReadAloud {
  text: string;
  status: ReadAloudStatus;
  highlighted: boolean;
  chunkIndex: number | null;
  onPlay: () => void;
  onStop: () => void;
}

export interface StimulusRendererProps {
  stimulus: QuizStimulus;
  /** Present only when the student is flagged and the stimulus has reviewed text. */
  readAloud?: StimulusReadAloud;
  /** Completed plays already recorded for this stimulus this attempt. */
  playsUsed?: number;
  /** Called once each time a play-limited stimulus finishes a complete play. */
  onPlayCompleted?: (stimulusId: string) => void;
  /** Called when the stimulus fails to load, after any quiet retries. */
  onLoadError?: (stimulusId: string) => void;
  /** False in teacher/review contexts — renders without play limits. */
  enforcePlayLimit?: boolean;
  /** Light (self-paced student / preview) vs dark (live student) surfaces. */
  light?: boolean;
  /** Set only inside a widget's own CSS container-query scope — see file header. */
  cqScaled?: boolean;
  /** Builds a selectable text layer on PDF pages, for passage quotes. */
  selectableText?: boolean;
  /** Draws a Doc or Slides file as a PDF so its text can be highlighted. */
  docAsPdf?: boolean;
  /** In the side panel: an image fits the panel's width and scrolls inside its height. */
  fill?: boolean;
  /** Text, PDFs, Docs and pictures offer the guide bar. */
  lineReader?: boolean;
  /** False hides the students' calculator type switch where the editor shows its own. */
  calculatorSwitch?: boolean;
}

/** Inner renderers also get the tool bar buttons their host owns. */
type InnerProps = StimulusRendererProps & {
  retryNonce: number;
  barTools?: React.ReactNode;
  /** A Doc or Slides file drawn as a PDF: its export URL, bar name and iframe fallback. */
  pdfSrc?: string;
  pdfName?: string;
  onPdfFallback?: () => void;
};

/** `min(Xpx, Ycqmin)`, only meaningful when the caller passes `cqScaled`. */
const mm = (px: number, cqmin: number) => `min(${px}px, ${cqmin}cqmin)`;

const surfaceCls = (light: boolean) =>
  light
    ? 'bg-white border border-slate-200'
    : 'bg-slate-800 border border-slate-700';
const mutedTextCls = (light: boolean) =>
  light ? 'text-slate-500' : 'text-slate-300';

/** Inline warning card with a reload scoped to what failed. */
export const StimulusErrorCard: React.FC<{
  light: boolean;
  onRetry: () => void;
  cqScaled?: boolean;
  message?: string;
  anchor?: ReturnType<typeof tourAttr>;
}> = ({
  light,
  onRetry,
  cqScaled,
  message = "This attachment didn't load. You can keep answering.",
  anchor = tourAttr('student.quiz.source-retry'),
}) => (
  <div
    className={`flex items-center rounded-xl ${cqScaled ? '' : 'gap-3 px-4 py-3 text-sm'} ${
      light
        ? 'bg-amber-50 border border-amber-200 text-amber-800'
        : 'bg-amber-500/15 border border-amber-500/40 text-amber-200'
    }`}
    style={
      cqScaled
        ? {
            gap: mm(12, 3),
            padding: `${mm(12, 3)} ${mm(16, 4)}`,
            fontSize: mm(14, 5.5),
          }
        : undefined
    }
    role="alert"
  >
    <AlertTriangle
      className={cqScaled ? 'shrink-0' : 'w-4 h-4 shrink-0'}
      style={cqScaled ? { width: mm(16, 4), height: mm(16, 4) } : undefined}
      aria-hidden
    />
    <span className="flex-1">{message}</span>
    <button
      {...anchor}
      type="button"
      onClick={onRetry}
      className={`inline-flex items-center rounded-lg font-bold transition-colors ${
        cqScaled ? '' : 'gap-1.5 px-2.5 py-1.5 text-xs'
      } ${
        light
          ? 'bg-white border border-amber-300 hover:bg-amber-100'
          : 'bg-slate-800 border border-amber-500/50 hover:bg-slate-700'
      }`}
      style={
        cqScaled
          ? {
              gap: mm(6, 1.5),
              padding: `${mm(6, 1.5)} ${mm(10, 2.5)}`,
              fontSize: mm(11, 4),
            }
          : undefined
      }
    >
      <RefreshCw
        className={cqScaled ? undefined : 'w-3.5 h-3.5'}
        style={
          cqScaled ? { width: mm(14, 3.5), height: mm(14, 3.5) } : undefined
        }
        aria-hidden
      />
      Reload
    </button>
  </div>
);

const PlayLimitCard: React.FC<{
  light: boolean;
  limit: number;
  cqScaled?: boolean;
}> = ({ light, limit, cqScaled }) => (
  <div
    className={`rounded-xl font-medium ${cqScaled ? '' : 'px-4 py-3 text-sm'} ${surfaceCls(light)} ${mutedTextCls(light)}`}
    style={
      cqScaled
        ? { padding: `${mm(12, 3)} ${mm(16, 4)}`, fontSize: mm(14, 5.5) }
        : undefined
    }
  >
    Play limit reached ({limit} {limit === 1 ? 'play' : 'plays'}).
  </div>
);

const PlaysRemainingNote: React.FC<{
  light: boolean;
  remaining: number;
  cqScaled?: boolean;
}> = ({ light, remaining, cqScaled }) => (
  <p
    className={`${cqScaled ? '' : 'text-xs mt-1'} ${mutedTextCls(light)}`}
    style={cqScaled ? { fontSize: mm(11, 4), marginTop: mm(4, 1) } : undefined}
  >
    {remaining} {remaining === 1 ? 'play' : 'plays'} remaining
  </p>
);

// ─── Image ───────────────────────────────────────────────────────────────────

export const IMAGE_AUTO_RETRIES = 2;
export const IMAGE_RETRY_DELAY_MS = 1500;

const ImageStimulus: React.FC<InnerProps> = ({
  stimulus,
  onLoadError,
  retryNonce,
  cqScaled,
  light = false,
  fill,
  barTools,
}) => {
  const [failed, setFailed] = useState(false);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [box, setBox] = useState<{
    w: number;
    maxH: number;
    beside: boolean;
  } | null>(null);
  const { zoom, scrollerRef, scroller, zoomIn, zoomOut, resetZoom } =
    useStimulusZoom({ dragPan: true });
  // Quiet retries before the Reload card; Drive pictures often fail once and then load.
  const [errors, setErrors] = useState(0);
  const [attempt, setAttempt] = useState(0);
  // Reset failure state when a retry remounts the element.
  const [prevNonce, setPrevNonce] = useState(retryNonce);
  if (prevNonce !== retryNonce) {
    setPrevNonce(retryNonce);
    setFailed(false);
    setErrors(0);
    setAttempt(0);
  }
  const waiting = errors > attempt && !failed;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(
      () => setAttempt(errors),
      IMAGE_RETRY_DELAY_MS * errors
    );
    return () => window.clearTimeout(timer);
  }, [waiting, errors]);

  useEffect(() => {
    if (!scroller) return;
    // clientWidth rounds up on fractional layouts and overflows by a sliver; the observer's width is exact and unscaled.
    const measure = (exactW?: number, exactH?: number) => {
      const maxH = parseFloat(getComputedStyle(scroller).maxHeight);
      const h = exactH && exactH > 0 ? exactH : scroller.clientHeight;
      setBox({
        w: exactW && exactW > 0 ? Math.floor(exactW) : scroller.clientWidth,
        maxH: Number.isFinite(maxH)
          ? maxH
          : fill && h > 0
            ? Math.floor(h)
            : window.innerHeight / 2,
        // Stacked above the question (phones) the panel caps its height, so the whole picture always fits.
        beside: !Number.isFinite(maxH),
      });
    };
    measure();
    const ro = new ResizeObserver((entries) =>
      measure(
        entries[0]?.contentBoxSize?.[0]?.inlineSize,
        entries[0]?.contentBoxSize?.[0]?.blockSize
      )
    );
    ro.observe(scroller);
    return () => ro.disconnect();
  }, [scroller, fill]);

  if (failed) return null;

  // The fitted size at 100%, scaled by zoom; inline it never upscales, in the panel it fits whole unless that leaves it too narrow to read.
  const fit =
    natural && natural.w > 0 && natural.h > 0 && box && box.w > 0
      ? fill
        ? panelImageFit(natural, box)
        : Math.min(1, box.w / natural.w, box.maxH / natural.h)
      : null;
  const size =
    natural && fit !== null
      ? {
          width: Math.floor(natural.w * fit * zoom),
          height: Math.floor(natural.h * fit * zoom),
        }
      : null;
  const capCls = cqScaled
    ? ''
    : fill
      ? 'max-h-[var(--stimulus-img-max,max(10rem,calc(45vh-4rem)))] lg:max-h-none'
      : 'max-h-[50vh]';

  return (
    <div
      className={`flex flex-col w-full rounded-xl overflow-hidden ${fill ? 'flex-1 min-h-[10rem]' : ''} ${surfaceCls(light)}`}
    >
      <StimulusZoomBar
        zoom={zoom}
        onZoomIn={zoomIn}
        onZoomOut={zoomOut}
        onReset={resetZoom}
        light={light}
        cqScaled={cqScaled}
        tools={barTools}
      />
      <div
        ref={scrollerRef}
        {...{ [LINE_READER_TARGET_ATTR]: '' }}
        data-testid="image-stimulus-viewport"
        className={`overflow-auto ${fill ? 'flex flex-1 min-h-0 [scrollbar-gutter:stable]' : ''} ${capCls}`}
        style={{
          touchAction: 'pan-x pan-y',
          ...(cqScaled ? { maxHeight: 'min(50vh, 60cqh)' } : undefined),
        }}
      >
        {!waiting && (
          <img
            key={`${retryNonce}-${attempt}`}
            src={stimulusMediaUrl(stimulus)}
            alt="Question stimulus"
            draggable={false}
            className={`block object-contain ${fill ? 'm-auto shrink-0' : 'mx-auto'} ${
              size ? 'max-w-none' : `max-w-full ${capCls}`
            }`}
            style={
              size ?? (cqScaled ? { maxHeight: 'min(50vh, 60cqh)' } : undefined)
            }
            onLoad={(e) =>
              setNatural({
                w: e.currentTarget.naturalWidth,
                h: e.currentTarget.naturalHeight,
              })
            }
            onError={() => {
              const next = errors + 1;
              setErrors(next);
              if (next <= IMAGE_AUTO_RETRIES) return;
              setFailed(true);
              onLoadError?.(stimulus.id);
            }}
          />
        )}
      </div>
    </div>
  );
};

// ─── Audio / Video (file URL or Drive-hosted bytes) ─────────────────────────

const AvStimulus: React.FC<StimulusRendererProps & { retryNonce: number }> = ({
  stimulus,
  playsUsed = 0,
  onPlayCompleted,
  onLoadError,
  enforcePlayLimit = true,
  light = false,
  cqScaled,
  retryNonce,
}) => {
  const [failed, setFailed] = useState(false);
  const [prevNonce, setPrevNonce] = useState(retryNonce);
  if (prevNonce !== retryNonce) {
    setPrevNonce(retryNonce);
    setFailed(false);
  }

  const limit = stimulus.playLimit;
  const remaining =
    enforcePlayLimit && limit && limit > 0 ? limit - playsUsed : null;
  if (remaining !== null && remaining <= 0) {
    return (
      <PlayLimitCard light={light} limit={limit ?? 0} cqScaled={cqScaled} />
    );
  }
  if (failed) return null;

  const src = stimulusMediaUrl(stimulus);
  // `key` stays OUTSIDE this object — spreading a key into JSX is a React 19
  // warning; it's passed explicitly on each element below.
  const shared = {
    src,
    controls: true,
    // Completed plays only — pausing/scrubbing never burns a play.
    onEnded: () => onPlayCompleted?.(stimulus.id),
    onError: () => {
      setFailed(true);
      onLoadError?.(stimulus.id);
    },
    // Keep the file un-savable in the obvious ways when plays are limited.
    controlsList: remaining !== null ? 'nodownload' : undefined,
  } as const;

  return (
    <div>
      {stimulus.type === 'audio' ? (
        <audio
          key={retryNonce}
          {...shared}
          className="w-full"
          preload="metadata"
        />
      ) : (
        <video
          key={retryNonce}
          {...shared}
          className={`w-full rounded-xl bg-black ${cqScaled ? '' : 'max-h-[50vh]'}`}
          style={cqScaled ? { maxHeight: 'min(50vh, 60cqh)' } : undefined}
          preload="metadata"
          playsInline
        />
      )}
      {remaining !== null && (
        <PlaysRemainingNote
          light={light}
          remaining={remaining}
          cqScaled={cqScaled}
        />
      )}
    </div>
  );
};

// ─── YouTube ─────────────────────────────────────────────────────────────────

const YouTubeStimulus: React.FC<
  StimulusRendererProps & { retryNonce: number }
> = ({
  stimulus,
  playsUsed = 0,
  onPlayCompleted,
  onLoadError,
  enforcePlayLimit = true,
  light = false,
  cqScaled,
  retryNonce,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayer | null>(null);
  const [failed, setFailed] = useState(false);
  const [prevNonce, setPrevNonce] = useState(retryNonce);
  if (prevNonce !== retryNonce) {
    setPrevNonce(retryNonce);
    setFailed(false);
  }

  const videoId = extractYouTubeId(stimulus.url);
  const limit = stimulus.playLimit;
  const remaining =
    enforcePlayLimit && limit && limit > 0 ? limit - playsUsed : null;
  const exhausted = remaining !== null && remaining <= 0;

  useEffect(() => {
    if (!videoId || exhausted || failed) return;
    const host = containerRef.current;
    if (!host) return;
    // The YT API replaces the target node, so give it a child to consume.
    const target = document.createElement('div');
    const targetId = `yt-stimulus-${stimulus.id}-${retryNonce}`;
    target.id = targetId;
    host.appendChild(target);
    let cancelled = false;
    loadYouTubeApi(() => {
      if (cancelled || !window.YT?.Player) return;
      playerRef.current = new window.YT.Player(targetId, {
        height: '100%',
        width: '100%',
        videoId,
        playerVars: { rel: 0, modestbranding: 1 },
        events: {
          onStateChange: (e) => {
            if (e.data === YT_PLAYER_STATE.ENDED) {
              onPlayCompleted?.(stimulus.id);
            }
          },
          onError: () => {
            onLoadError?.(stimulus.id);
            setFailed(true);
          },
        },
      });
    });
    return () => {
      cancelled = true;
      try {
        playerRef.current?.destroy();
      } catch {
        // Player may already be gone; nothing to clean up.
      }
      playerRef.current = null;
      target.remove();
    };
    // The callbacks come from stable useCallbacks upstream, so including
    // them here doesn't churn the player in practice.
  }, [
    videoId,
    stimulus.id,
    retryNonce,
    exhausted,
    failed,
    onPlayCompleted,
    onLoadError,
  ]);

  if (!videoId) return null;
  if (exhausted)
    return (
      <PlayLimitCard light={light} limit={limit ?? 0} cqScaled={cqScaled} />
    );
  if (failed) return null;
  return (
    <div>
      <div
        ref={containerRef}
        className="w-full aspect-video rounded-xl overflow-hidden bg-black"
      />
      {remaining !== null && (
        <PlaysRemainingNote
          light={light}
          remaining={remaining}
          cqScaled={cqScaled}
        />
      )}
    </div>
  );
};

// ─── Google Doc / Slides embed ───────────────────────────────────────────────

const GdocStimulus: React.FC<
  StimulusRendererProps & { retryNonce: number }
> = ({ stimulus, retryNonce, cqScaled }) => (
  <iframe
    key={retryNonce}
    src={convertToEmbedUrl(stimulus.url)}
    title="Question stimulus document"
    {...{ [LINE_READER_TARGET_ATTR]: '' }}
    className={`w-full h-full rounded-xl bg-white ${cqScaled ? '' : 'min-h-[320px]'}`}
    style={cqScaled ? { minHeight: mm(320, 60) } : undefined}
    sandbox="allow-scripts allow-same-origin allow-popups"
  />
);

// ─── Desmos calculator ───────────────────────────────────────────────────────

const CALCULATOR_KIND_KEYS: Record<QuizCalculatorKind, string> = {
  graphing: 'quizStimulusTabs.calculatorGraphing',
  scientific: 'quizStimulusTabs.calculatorScientific',
  'four-function': 'quizStimulusTabs.calculatorFourFunction',
};

/** No allow-popups: links out of Desmos would leave the quiz. */
const CalculatorStimulus: React.FC<
  StimulusRendererProps & { retryNonce: number }
> = ({
  stimulus,
  retryNonce,
  cqScaled,
  light = false,
  calculatorSwitch = true,
}) => {
  const { t } = useTranslation();
  const teacherKind = stimulus.calculator ?? 'graphing';
  const [picked, setPicked] = useState({
    from: teacherKind,
    kind: teacherKind,
  });
  // A teacher's new Type resets the student's pick (editor preview).
  if (picked.from !== teacherKind) {
    setPicked({ from: teacherKind, kind: teacherKind });
  }
  const canSwitch = calculatorSwitch && stimulus.calculatorSwitch === true;
  const kind = canSwitch ? picked.kind : teacherKind;
  return (
    <div className="flex h-full flex-col gap-2">
      {canSwitch && (
        <SegmentedControl
          role="radiogroup"
          ariaLabel={t('quizStimulusTabs.calculatorType', 'Calculator type')}
          value={kind}
          onChange={(k) => setPicked({ from: teacherKind, kind: k })}
          tone={light ? 'light' : 'dark'}
          size="sm"
          className="self-start"
          options={CALCULATOR_KINDS.map((k) => ({
            value: k.value,
            label: t(CALCULATOR_KIND_KEYS[k.value], k.label),
          }))}
        />
      )}
      <iframe
        key={`${retryNonce}-${kind}`}
        src={desmosCalculatorUrl(kind)}
        title="Desmos calculator"
        className={`w-full flex-1 rounded-xl bg-white ${cqScaled ? '' : 'min-h-[360px]'}`}
        style={cqScaled ? { minHeight: mm(360, 70) } : undefined}
        sandbox="allow-scripts allow-same-origin"
      />
    </div>
  );
};

// ─── Text passage ────────────────────────────────────────────────────────────

/**
 * A passage the student reads (D16). No file, no network: the text travels
 * on the stimulus itself, so there is nothing here that can fail to load.
 * Whitespace is preserved because a passage's line breaks are the author's.
 */
const TextStimulus: React.FC<StimulusRendererProps> = ({
  stimulus,
  light = false,
  cqScaled,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  // Highlights repaint once the passage text is in place.
  useLayoutEffect(() => {
    ref.current?.dispatchEvent(
      new Event(ANNOTATE_ROOT_READY_EVENT, { bubbles: true })
    );
  }, [stimulus.text]);
  return (
    <div
      ref={ref}
      {...{ [ANNOTATE_ROOT_ATTR]: 'text', [LINE_READER_TARGET_ATTR]: '' }}
      className={`w-full h-full overflow-auto rounded-xl leading-relaxed whitespace-pre-wrap ${
        cqScaled ? '' : 'min-h-[120px] p-4 text-base'
      } ${light ? 'bg-white text-slate-800' : 'bg-slate-800/60 text-slate-100'}`}
      style={
        cqScaled
          ? { minHeight: mm(120, 30), padding: mm(16, 4), fontSize: mm(16, 6) }
          : undefined
      }
    >
      {stimulus.text ?? ''}
    </div>
  );
};

// ─── Word bank ───────────────────────────────────────────────────────────────

/** One tile per line; a tap fills the current blank when the question takes typed answers. */
const WordBankStimulus: React.FC<StimulusRendererProps> = ({
  stimulus,
  light = false,
  cqScaled,
}) => {
  const { t } = useTranslation();
  const fill = useContext(WordBankFillContext);
  const groups = useMemo(() => parseWordBank(stimulus.text), [stimulus.text]);
  const cols = wordBankColumns(stimulus.wordBankColumns);
  const minCol = cqScaled ? mm(160, 30) : '10rem';
  const tileCls = `rounded-lg border-2 text-center font-semibold shadow-sm ${
    light
      ? 'border-slate-300 bg-white text-slate-800'
      : 'border-slate-600 bg-slate-800 text-slate-100'
  }`;
  const tapCls = `transition-colors [-webkit-tap-highlight-color:transparent] focus-visible:outline-2 focus-visible:outline-brand-blue-primary ${
    light
      ? 'hover:border-brand-blue-primary/60 hover:bg-brand-blue-lighter active:bg-brand-blue-primary active:text-white'
      : 'hover:border-slate-400 hover:bg-slate-700 active:bg-brand-blue-primary'
  }`;
  return (
    <div
      className={`w-full h-full overflow-auto rounded-xl ${
        cqScaled ? '' : 'p-4'
      } ${light ? 'bg-white' : 'bg-slate-800/60'}`}
      style={cqScaled ? { padding: mm(16, 4) } : undefined}
    >
      {fill && (
        <p
          className={`font-semibold ${cqScaled ? '' : 'mb-3 text-sm'} ${mutedTextCls(light)}`}
          style={
            cqScaled
              ? { marginBottom: mm(12, 3), fontSize: mm(14, 5) }
              : undefined
          }
        >
          {t('quizBlanks.tapToFill', 'Tap a choice to add it to your answer.')}
        </p>
      )}
      <div
        className={`flex flex-col ${cqScaled ? '' : 'gap-5'}`}
        style={cqScaled ? { gap: mm(20, 4) } : undefined}
      >
        {groups.map((group, gi) => (
          <div
            key={gi}
            className={`grid ${cqScaled ? '' : 'gap-2'}`}
            style={{
              // The teacher's column count, dropping a column when one would get too narrow.
              gridTemplateColumns: `repeat(auto-fill, minmax(max(${minCol}, calc((100% - ${cols - 1} * 0.5rem) / ${cols})), 1fr))`,
              ...(cqScaled ? { gap: mm(8, 2) } : {}),
            }}
          >
            {group.map((choice) =>
              fill ? (
                <button
                  {...tourAttr('student.quiz.word-bank-word')}
                  key={choice}
                  type="button"
                  onClick={() => fill(choice)}
                  className={`min-h-[48px] px-3 py-2 text-base ${tileCls} ${tapCls}`}
                >
                  {choice}
                </button>
              ) : (
                <div
                  key={choice}
                  className={`${tileCls} ${cqScaled ? '' : 'px-3 py-2 text-base'}`}
                  style={
                    cqScaled
                      ? {
                          padding: `${mm(8, 2)} ${mm(12, 3)}`,
                          fontSize: mm(16, 6),
                        }
                      : undefined
                  }
                >
                  {choice}
                </div>
              )
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

// ─── PDF (pdf.js with Drive-preview fallback) ────────────────────────────────

/** One page: a stable wrapper sized by CSS, holding the latest canvas render. */
type PdfPageSlot = {
  page: PDFPageProxy;
  wrapper: HTMLDivElement;
  /** Page size in CSS px at scale 1. */
  width: number;
  height: number;
  /** Scale of the canvas currently shown; 0 before the first render. */
  scale: number;
  canvas: HTMLCanvasElement | null;
  task: RenderTask | null;
  text: { cancel: () => void };
  visible: boolean;
};

// About 32 MB of pixels per page; keeps a 400% zoom inside Chromebook memory.
const PDF_MAX_CANVAS_PIXELS = 8_000_000;
// Pages scrolled out of view drop back to this scale to free memory.
const PDF_OFFSCREEN_SCALE = 1.5;

const pdfTargetScale = (slot: PdfPageSlot, cssWidth: number) => {
  const dpr = window.devicePixelRatio || 1;
  const wanted = (cssWidth / slot.width) * dpr;
  const cap = Math.sqrt(PDF_MAX_CANVAS_PIXELS / (slot.width * slot.height));
  return Math.max(0.5, Math.min(wanted, cap));
};

async function renderPdfSlot(slot: PdfPageSlot, scale: number) {
  slot.task?.cancel();
  const viewport = slot.page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const task = slot.page.render({ canvasContext: ctx, canvas, viewport });
  slot.task = task;
  try {
    await task.promise;
  } catch {
    // Cancelled by a newer render of the same page.
    return;
  }
  if (slot.task !== task) return;
  slot.task = null;
  slot.scale = scale;
  // Swap only once drawn, so a zoom never flashes a blank page.
  if (slot.canvas) slot.wrapper.replaceChild(canvas, slot.canvas);
  else slot.wrapper.prepend(canvas);
  slot.canvas = canvas;
}

/** Sizes each page's selectable text layer to the page's on-screen width. */
const applyPdfTextScale = (slots: PdfPageSlot[], cssWidth: number) => {
  for (const slot of slots) {
    slot.wrapper.style.setProperty(
      '--total-scale-factor',
      String(cssWidth / slot.width)
    );
  }
};

const PdfStimulus: React.FC<InnerProps> = ({
  stimulus,
  light = false,
  onLoadError,
  cqScaled,
  retryNonce,
  selectableText = false,
  barTools,
  pdfSrc,
  pdfName = 'PDF',
  onPdfFallback,
}) => {
  const [state, setState] = useState<
    'loading' | 'ready' | 'fallback' | 'error'
  >('loading');
  const [pageCount, setPageCount] = useState(0);
  const { zoom, scrollerRef, scroller, zoomIn, zoomOut, resetZoom } =
    useStimulusZoom();
  const pagesHostRef = useRef<HTMLDivElement | null>(null);
  const slotsRef = useRef<PdfPageSlot[]>([]);
  const loadingTaskRef = useRef<PDFDocumentLoadingTask | null>(null);
  const zoomRef = useRef(zoom);
  const scheduleSyncRef = useRef<(() => void) | null>(null);
  const onLoadErrorRef = useRef(onLoadError);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  onLoadErrorRef.current = onLoadError;

  const [prevNonce, setPrevNonce] = useState(retryNonce);
  if (prevNonce !== retryNonce) {
    setPrevNonce(retryNonce);
    setState('loading');
  }

  useLayoutEffect(() => {
    zoomRef.current = zoom;
    const host = pagesHostRef.current;
    if (host) applyPdfTextScale(slotsRef.current, host.clientWidth * zoom);
    scheduleSyncRef.current?.();
  }, [zoom]);

  useEffect(
    () => () => {
      for (const slot of slotsRef.current) {
        slot.task?.cancel();
        slot.text.cancel();
      }
      void loadingTaskRef.current?.destroy();
    },
    []
  );

  useEffect(() => {
    if (state !== 'loading') return;
    let cancelled = false;
    const run = async () => {
      try {
        const src =
          pdfSrc ??
          (stimulus.driveFileId
            ? driveMediaUrl(stimulus.driveFileId)
            : stimulus.url);
        if (!src) throw new Error('No PDF source available');
        const res = await fetch(src);
        if (!res.ok) throw new Error(`PDF fetch failed (${res.status})`);
        const bytes = await res.arrayBuffer();
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          'pdfjs-dist/build/pdf.worker.min.mjs',
          import.meta.url
        ).toString();
        const loadingTask = pdfjs.getDocument({ data: bytes });
        const doc = await loadingTask.promise;
        if (cancelled) {
          void loadingTask.destroy();
          return;
        }
        for (const slot of slotsRef.current) {
          slot.task?.cancel();
          slot.text.cancel();
        }
        void loadingTaskRef.current?.destroy();
        loadingTaskRef.current = loadingTask;
        setPageCount(doc.numPages);
        const slots: PdfPageSlot[] = [];
        for (let n = 1; n <= doc.numPages; n++) {
          const page = await doc.getPage(n);
          if (cancelled) return;
          const { width, height } = page.getViewport({ scale: 1 });
          const wrapper = document.createElement('div');
          wrapper.className = 'quiz-pdf-page';
          wrapper.style.aspectRatio = `${width} / ${height}`;
          let text: PdfPageSlot['text'] = { cancel: () => undefined };
          if (selectableText) {
            const textLayer = document.createElement('div');
            textLayer.className = 'textLayer';
            textLayer.setAttribute(ANNOTATE_ROOT_ATTR, `p${n}`);
            wrapper.append(textLayer);
            const layer = new pdfjs.TextLayer({
              textContentSource: page.streamTextContent(),
              container: textLayer,
              viewport: page.getViewport({ scale: 1 }),
            });
            void layer
              .render()
              .then(() =>
                wrapper.dispatchEvent(
                  new Event(ANNOTATE_ROOT_READY_EVENT, { bubbles: true })
                )
              )
              .catch(() => undefined);
            text = layer;
          }
          slots.push({
            page,
            wrapper,
            width,
            height,
            scale: 0,
            canvas: null,
            task: null,
            text,
            visible: true,
          });
        }
        const host = pagesHostRef.current;
        if (!host) return;
        host.replaceChildren(...slots.map((s) => s.wrapper));
        slotsRef.current = slots;
        host.dispatchEvent(
          new Event(ANNOTATE_ROOT_READY_EVENT, { bubbles: true })
        );
        const cssWidth = (host.clientWidth || 600) * zoomRef.current;
        applyPdfTextScale(slots, cssWidth);
        for (const slot of slots) {
          if (cancelled) return;
          await renderPdfSlot(
            slot,
            Math.min(pdfTargetScale(slot, cssWidth), PDF_OFFSCREEN_SCALE)
          );
        }
        if (cancelled) return;
        setState('ready');
      } catch (err) {
        if (cancelled) return;
        console.warn('[PdfStimulus] pdf.js render failed:', err);
        if (onPdfFallback) {
          onPdfFallback();
          return;
        }
        // Drive-hosted PDFs degrade to the preview iframe so students are
        // never stranded; pasted non-Drive URLs show the error card.
        if (stimulus.driveFileId) {
          setState('fallback');
        } else {
          onLoadErrorRef.current?.(stimulus.id);
          setState('error');
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [
    state,
    stimulus.id,
    stimulus.driveFileId,
    stimulus.url,
    selectableText,
    pdfSrc,
    onPdfFallback,
  ]);

  // Re-render pages near the viewport at the zoomed size once zooming settles.
  useEffect(() => {
    const host = pagesHostRef.current;
    if (state !== 'ready' || !host || !scroller) return;
    const slots = slotsRef.current;
    let timer = 0;
    const sync = () => {
      const cssWidth = host.clientWidth * zoomRef.current;
      if (cssWidth <= 0) return;
      for (const slot of slots) {
        const target = pdfTargetScale(slot, cssWidth);
        if (slot.visible) {
          if (Math.abs(slot.scale - target) / target > 0.15) {
            void renderPdfSlot(slot, target);
          }
        } else if (slot.scale > PDF_OFFSCREEN_SCALE * 1.2) {
          void renderPdfSlot(slot, Math.min(target, PDF_OFFSCREEN_SCALE));
        }
      }
    };
    const schedule = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(sync, 150);
    };
    const io =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(
            (entries) => {
              for (const entry of entries) {
                const slot = slots.find((s) => s.wrapper === entry.target);
                if (slot) slot.visible = entry.isIntersecting;
              }
              schedule();
            },
            { root: scroller, rootMargin: '50% 0px' }
          );
    for (const slot of slots) io?.observe(slot.wrapper);
    const ro = new ResizeObserver(() => {
      applyPdfTextScale(slots, host.clientWidth * zoomRef.current);
      schedule();
    });
    ro.observe(host);
    scheduleSyncRef.current = schedule;
    return () => {
      window.clearTimeout(timer);
      io?.disconnect();
      ro.disconnect();
      scheduleSyncRef.current = null;
    };
  }, [state, scroller]);

  if (state === 'fallback' && stimulus.driveFileId) {
    return (
      <iframe
        src={drivePreviewUrl(stimulus.driveFileId)}
        title="Question stimulus PDF"
        {...{ [LINE_READER_TARGET_ATTR]: '' }}
        className={`w-full h-full rounded-xl bg-white ${cqScaled ? '' : 'min-h-[320px]'}`}
        style={cqScaled ? { minHeight: mm(320, 60) } : undefined}
        sandbox="allow-scripts allow-same-origin allow-popups"
      />
    );
  }
  if (state === 'error') return null;

  return (
    <div
      className={`flex flex-col h-full rounded-xl overflow-hidden ${cqScaled ? '' : 'min-h-[320px]'} ${surfaceCls(light)}`}
      style={cqScaled ? { minHeight: mm(320, 60) } : undefined}
    >
      <StimulusZoomBar
        zoom={zoom}
        onZoomIn={zoomIn}
        onZoomOut={zoomOut}
        onReset={resetZoom}
        light={light}
        cqScaled={cqScaled}
        tools={barTools}
      >
        <FileText
          className={cqScaled ? 'shrink-0' : 'w-3.5 h-3.5 shrink-0'}
          style={
            cqScaled ? { width: mm(14, 3.5), height: mm(14, 3.5) } : undefined
          }
          aria-hidden
        />
        <span className="truncate">
          {pdfName}
          {pageCount > 0 ? ` · ${pageCount} pages` : ''}
        </span>
      </StimulusZoomBar>
      <div
        ref={scrollerRef}
        {...{ [LINE_READER_TARGET_ATTR]: '' }}
        className={`relative flex-1 overflow-auto bg-slate-500/10 ${cqScaled ? '' : 'p-2'}`}
        style={{
          touchAction: 'pan-x pan-y',
          ...(cqScaled ? { padding: mm(8, 2) } : undefined),
        }}
      >
        {state === 'loading' && (
          <div
            className={`absolute inset-0 flex items-center justify-center ${mutedTextCls(light)}`}
          >
            <Loader2
              className={cqScaled ? 'animate-spin' : 'w-6 h-6 animate-spin'}
              style={
                cqScaled ? { width: mm(24, 6), height: mm(24, 6) } : undefined
              }
              aria-label="Loading PDF"
            />
          </div>
        )}
        <div
          ref={pagesHostRef}
          className={`quiz-pdf-pages flex flex-col ${cqScaled ? '' : 'gap-2'}`}
          style={{
            ['--pdf-zoom' as string]: zoom,
            ...(cqScaled ? { gap: mm(8, 2) } : undefined),
          }}
        />
      </div>
    </div>
  );
};

// ─── Per-type dispatcher with the scoped retry wrapper ──────────────────────

const StimulusReadAloudHeader: React.FC<{
  readAloud: StimulusReadAloud;
  light: boolean;
  cqScaled?: boolean;
}> = ({ readAloud, light, cqScaled }) => {
  const { t } = useTranslation();
  return (
    <div
      className={`flex items-center rounded-2xl transition-colors ${
        cqScaled ? '' : 'gap-2 pr-3'
      } ${readAloud.highlighted ? READ_ALOUD_HIGHLIGHT_CLASS : ''}`}
      style={cqScaled ? { gap: mm(8, 2), paddingRight: mm(12, 3) } : undefined}
    >
      <ReadAloudButton
        label={t('quizReadAloud.readPassage', 'Read passage aloud')}
        status={readAloud.status}
        onClick={readAloud.onPlay}
        onStop={readAloud.onStop}
        variant="ghost"
      />
      <span
        className={`font-bold ${cqScaled ? '' : 'text-xs'} ${light ? 'text-slate-600' : 'text-slate-300'}`}
        style={cqScaled ? { fontSize: mm(11, 4) } : undefined}
      >
        {t('quizReadAloud.passage', 'Passage')}
      </span>
    </div>
  );
};

const StimulusReadAloudPane: React.FC<{
  readAloud: StimulusReadAloud;
  light: boolean;
  cqScaled?: boolean;
}> = ({ readAloud, light, cqScaled }) => {
  const chunks = useMemo(
    () => chunkReadAloudText(readAloud.text),
    [readAloud.text]
  );
  return (
    <div
      data-testid="stimulus-read-aloud-pane"
      className={`rounded-xl border leading-relaxed ${cqScaled ? '' : 'p-3 text-sm'} ${
        light
          ? 'border-slate-200 bg-white text-slate-800'
          : 'border-slate-700 bg-slate-800/60 text-slate-100'
      }`}
      style={
        cqScaled ? { padding: mm(12, 3), fontSize: mm(14, 5.5) } : undefined
      }
    >
      {chunks.map((chunk, i) => (
        <p
          key={i}
          className={`whitespace-pre-line rounded-lg transition-colors ${
            cqScaled ? '' : 'px-2 py-1'
          } ${i === readAloud.chunkIndex ? READ_ALOUD_HIGHLIGHT_CLASS : ''}`}
          style={cqScaled ? { padding: `${mm(4, 1)} ${mm(8, 2)}` } : undefined}
        >
          {chunk}
        </p>
      ))}
    </div>
  );
};

const docPdfName = (url: string) =>
  /presentation/i.test(url)
    ? 'Slides'
    : /spreadsheets/i.test(url)
      ? 'Sheet'
      : 'Document';

const READER_TYPES = new Set<QuizStimulus['type']>([
  'text',
  'pdf',
  'gdoc-embed',
  'image',
]);

export const StimulusRenderer: React.FC<StimulusRendererProps> = (props) => {
  const { stimulus, light = false, readAloud, cqScaled, fill } = props;
  const [retryNonce, setRetryNonce] = useState(0);
  const [failed, setFailed] = useState(false);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const readerAvailable =
    props.lineReader === true && READER_TYPES.has(stimulus.type);
  const [readerOn, setReaderOn] = useState(false);
  // With highlights on, a Doc or Slides file is drawn as a PDF so its text can be selected; private files keep the embed.
  const [docEmbedOnly, setDocEmbedOnly] = useState(false);
  const docId =
    props.selectableText && props.docAsPdf && !docEmbedOnly
      ? stimulusDocFileId(stimulus)
      : null;
  const docPdfSrc = docId ? drivePdfExportUrl(docId) : null;
  const handleDocFallback = useCallback(() => setDocEmbedOnly(true), []);
  const selectable =
    stimulus.type === 'text' || stimulus.type === 'pdf' || !!docPdfSrc;
  const ownBar =
    readerAvailable &&
    (stimulus.type === 'text' ||
      (stimulus.type === 'gdoc-embed' && !docPdfSrc));
  const readerToggle = readerAvailable ? (
    <LineReaderToggle on={readerOn} onChange={setReaderOn} light={light} />
  ) : undefined;

  const parentOnLoadError = props.onLoadError;
  const handleLoadError = useCallback(
    (id: string) => {
      // Show the retry card; log upstream.
      setFailed(true);
      parentOnLoadError?.(id);
    },
    [parentOnLoadError]
  );
  const handleRetry = useCallback(() => {
    // Clearing `failed` and bumping the nonce remounts/refetches ONLY this
    // stimulus; a renewed failure sets `failed` again via handleLoadError.
    setFailed(false);
    setRetryNonce((n) => n + 1);
  }, []);

  const inner: InnerProps = {
    ...props,
    onLoadError: handleLoadError,
    retryNonce,
    barTools: readerToggle,
  };

  let body: React.ReactNode = null;
  switch (stimulus.type) {
    case 'image':
      body = <ImageStimulus {...inner} />;
      break;
    case 'audio':
    case 'video':
      body = <AvStimulus {...inner} />;
      break;
    case 'youtube':
      body = <YouTubeStimulus {...inner} />;
      break;
    case 'gdoc-embed':
      body = docPdfSrc ? (
        <PdfStimulus
          {...inner}
          pdfSrc={docPdfSrc}
          pdfName={docPdfName(stimulus.url)}
          onPdfFallback={handleDocFallback}
        />
      ) : (
        <GdocStimulus {...inner} />
      );
      break;
    case 'pdf':
      body = <PdfStimulus {...inner} />;
      break;
    case 'text':
      body = <TextStimulus {...inner} />;
      break;
    case 'word-bank':
      body = <WordBankStimulus {...inner} />;
      break;
    case 'calculator':
      body = <CalculatorStimulus {...inner} />;
      break;
  }

  return (
    <div
      ref={hostRef}
      className={`flex flex-col h-full ${fill ? 'min-h-0' : ''} ${cqScaled ? '' : 'gap-2'} ${selectable ? 'select-text' : ''}`}
      style={cqScaled ? { gap: mm(8, 2) } : undefined}
      data-stimulus-id={stimulus.id}
      data-stimulus-quotable={selectable ? 'true' : undefined}
      // Inside a widget window, selecting text must not drag the window.
      data-no-drag={selectable ? 'true' : undefined}
    >
      {readAloud && (
        <StimulusReadAloudHeader
          readAloud={readAloud}
          light={light}
          cqScaled={cqScaled}
        />
      )}
      {failed && (
        <StimulusErrorCard
          light={light}
          onRetry={handleRetry}
          cqScaled={cqScaled}
        />
      )}
      {ownBar ? (
        <div
          className={`flex flex-col h-full min-h-0 rounded-xl overflow-hidden ${surfaceCls(light)}`}
        >
          <StimulusZoomBar
            light={light}
            cqScaled={cqScaled}
            tools={readerToggle}
          >
            <FileText
              className={cqScaled ? 'shrink-0' : 'w-3.5 h-3.5 shrink-0'}
              style={
                cqScaled
                  ? { width: mm(14, 3.5), height: mm(14, 3.5) }
                  : undefined
              }
              aria-hidden
            />
            <span className="truncate">
              {stimulus.label ||
                (stimulus.type === 'text' ? 'Text' : 'Document')}
            </span>
          </StimulusZoomBar>
          <div className="flex-1 min-h-0">{body}</div>
        </div>
      ) : (
        body
      )}
      {readerAvailable && readerOn && <LineReader hostRef={hostRef} />}
      {readAloud && readAloud.status !== 'idle' && (
        <StimulusReadAloudPane
          readAloud={readAloud}
          light={light}
          cqScaled={cqScaled}
        />
      )}
    </div>
  );
};

// ─── Collapsible wrapper (monitor + review contexts) ─────────────────────────

export const CollapsibleStimuli: React.FC<{
  stimuli: QuizStimulus[];
  light?: boolean;
  /** Optional label override, e.g. "Stimuli". */
  label?: string;
  /** Set only inside a widget's own CSS container-query scope — see file header. */
  cqScaled?: boolean;
}> = ({ stimuli, light = true, label, cqScaled }) => {
  const [open, setOpen] = useState(false);
  if (stimuli.length === 0) return null;
  return (
    <div>
      <button
        {...tourAttr('student.quiz.sources-toggle')}
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`inline-flex items-center font-bold rounded-lg transition-colors ${
          cqScaled ? '' : 'gap-1.5 text-xs px-2 py-1'
        } ${
          light
            ? 'text-slate-600 hover:bg-slate-100'
            : 'text-slate-300 hover:bg-slate-700/50'
        }`}
        style={
          cqScaled
            ? {
                gap: mm(6, 1.5),
                fontSize: mm(11, 4),
                padding: `${mm(4, 1)} ${mm(8, 2)}`,
              }
            : undefined
        }
        aria-expanded={open}
      >
        {open ? (
          <ChevronDown
            className={cqScaled ? undefined : 'w-3.5 h-3.5'}
            style={
              cqScaled ? { width: mm(14, 3.5), height: mm(14, 3.5) } : undefined
            }
            aria-hidden
          />
        ) : (
          <ChevronRight
            className={cqScaled ? undefined : 'w-3.5 h-3.5'}
            style={
              cqScaled ? { width: mm(14, 3.5), height: mm(14, 3.5) } : undefined
            }
            aria-hidden
          />
        )}
        <Paperclip
          className={cqScaled ? undefined : 'w-3.5 h-3.5'}
          style={
            cqScaled ? { width: mm(14, 3.5), height: mm(14, 3.5) } : undefined
          }
          aria-hidden
        />
        {label ??
          `${stimuli.length} ${stimuli.length === 1 ? 'attachment' : 'attachments'}`}
      </button>
      {open && (
        <div
          className={`flex flex-col ${cqScaled ? '' : 'mt-2 space-y-3'}`}
          style={cqScaled ? { marginTop: mm(8, 2), gap: mm(12, 3) } : undefined}
        >
          {stimuli.map((s) => (
            <StimulusRenderer
              key={s.id}
              stimulus={s}
              light={light}
              enforcePlayLimit={false}
              cqScaled={cqScaled}
            />
          ))}
        </div>
      )}
    </div>
  );
};
