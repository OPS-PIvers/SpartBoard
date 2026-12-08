import { Button } from '@/components/common/Button';
import { useDialog } from '@/context/useDialog';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  AlertTriangle,
  Contrast,
  FileScan,
  HardDrive,
  Loader2,
  Maximize2,
  Pencil,
  RotateCw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  ArtifactArchiveEntry,
  PaperPrivateAnswer,
  QuizResponseAnswer,
} from '@/types';
import { handwritingArtifact } from '@/utils/paperWritten';
import { FIB_BLANK_SEP } from '@/utils/quizFibBlanks';
import {
  PaperCropUnavailableError,
  isScanSuperseded,
  needsSnapshotConfirm,
  transcriptHtmlToEditText,
  uncertainSnippets,
  type PaperCropResolver,
  type PaperWrittenActions,
} from '@/utils/paperCropFetch';
import { enhancedScanUrl } from '@/utils/scanContrast';
import { tourTypeAttr } from '@/config/tourAnchors';
import type { ImageSizePx } from '@/utils/paperMarkupRender';
import type { PaperMarkupBinding } from './markup/types';
import { usePaperMarkupEditor } from './markup/usePaperMarkupEditor';
import { PaperMarkupToolbar } from './markup/PaperMarkupToolbar';
import { PaperMarkupLayer } from './markup/PaperMarkupLayer';
import { MarkupPopovers } from './markup/MarkupPopovers';
import { MarkupCommentList } from './markup/MarkupCommentList';
import { EarlierScanNotice } from './markup/EarlierScanNotice';
import { handleMarkupKey } from './markup/markupKeys';
import { SectionLabel } from '@/components/common/SectionLabel';

// Widths relative to the panel; 1 is fit to width.
const ZOOM_STEPS = [0.5, 0.75, 1, 1.5, 2, 3] as const;
const FIT_IDX = ZOOM_STEPS.indexOf(1);
const DEFAULT_ZOOM_IDX = ZOOM_STEPS.indexOf(0.75);

export interface PaperCropPanelProps {
  /** Printed question number, for the image's alt text. */
  questionNumber: number;
  sessionId: string;
  responseKey: string;
  questionId: string;
  answer: Pick<
    QuizResponseAnswer,
    'answer' | 'artifacts' | 'paperScanId' | 'paperTranscript'
  >;
  /** Teacher-only transcription record; null while loading or absent. */
  privateDoc: PaperPrivateAnswer | null;
  archive?: ArtifactArchiveEntry;
  /** The saved grade anchors highlights to a snapshot an edit would replace. */
  hasSnapshot: boolean;
  resolveCrop: PaperCropResolver;
  /** Omit for a read-only panel. */
  actions?: PaperWrittenActions;
  onConnectDrive?: () => void;
  /** Called after the answer text changed on the server. */
  onAnswerChanged?: () => void;
  /** Turns on image markup; omitted, the panel is exactly the plain viewer. */
  markup?: PaperMarkupBinding;
}

type CropState =
  | { kind: 'loading' }
  | { kind: 'ready'; url: string; key: string }
  | { kind: 'error'; permanent: boolean };

type Busy = 'save' | 'retry' | 'transcribe' | 'newScan' | null;

export const PaperCropPanel: React.FC<PaperCropPanelProps> = ({
  questionNumber,
  sessionId,
  responseKey,
  questionId,
  answer,
  privateDoc,
  archive,
  hasSnapshot,
  resolveCrop,
  actions,
  onConnectDrive,
  onAnswerChanged,
  markup,
}) => {
  const { t } = useTranslation();
  const { showConfirm } = useDialog();
  const tp = (key: string, params?: Record<string, unknown>) =>
    t(`quizMediaResponse.grading.paper.${key}`, params);

  const artifact = handwritingArtifact(answer);
  const [crop, setCrop] = useState<CropState>({ kind: 'loading' });
  const [reloadNonce, setReloadNonce] = useState(0);
  const [zoomIdx, setZoomIdx] = useState<number>(DEFAULT_ZOOM_IDX);
  const [contrast, setContrast] = useState(true);
  const [enhanced, setEnhanced] = useState<{
    key: string;
    url: string | null;
  } | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [imageSize, setImageSize] = useState<ImageSizePx | null>(null);
  const sectionRef = React.useRef<HTMLElement | null>(null);
  const scrollRef = React.useRef<HTMLDivElement | null>(null);
  const markupBox = markup?.box.status === 'ready' ? markup.box.box : null;
  const markupEditor = usePaperMarkupEditor(markup, markupBox?.boxMm ?? null);

  const resolveRef = React.useRef(resolveCrop);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in effects
  resolveRef.current = resolveCrop;
  const cropKey = [
    sessionId,
    responseKey,
    questionId,
    artifact?.id ?? '',
    artifact?.storagePath ?? '',
    archive?.archiveStatus ?? '',
    archive?.driveFileId ?? '',
    reloadNonce,
  ].join('|');

  useEffect(() => {
    let cancelled = false;
    let created: string | null = null;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- resets to loading before an async crop fetch
    setCrop({ kind: 'loading' });
    resolveRef
      .current({ sessionId, responseKey, questionId, artifact, archive })
      .then((url) => {
        if (url.startsWith('blob:')) created = url;
        if (cancelled) {
          if (created) URL.revokeObjectURL(created);
          return;
        }
        setCrop({ kind: 'ready', url, key: cropKey });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const permanent =
          err instanceof PaperCropUnavailableError &&
          (err.reason === 'deleted' || err.reason === 'no-crop');
        setCrop({ kind: 'error', permanent });
      });
    return () => {
      cancelled = true;
      if (created) URL.revokeObjectURL(created);
    };
    // cropKey carries every input that changes which image loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cropKey]);

  const readyUrl = crop.kind === 'ready' ? crop.url : null;
  const readyKey = crop.kind === 'ready' ? crop.key : null;
  useEffect(() => {
    if (!contrast || !readyUrl || !readyKey) return;
    let cancelled = false;
    let made: string | null = null;
    void enhancedScanUrl(readyUrl).then((url) => {
      made = url;
      if (cancelled) {
        if (url) URL.revokeObjectURL(url);
        return;
      }
      setEnhanced({ key: readyKey, url });
    });
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [contrast, readyUrl, readyKey]);
  const enhancing = contrast && !!readyKey && enhanced?.key !== readyKey;
  const shownUrl = enhancing
    ? null
    : contrast && enhanced?.key === readyKey && enhanced.url
      ? enhanced.url
      : readyUrl;

  const status = privateDoc?.status ?? answer.paperTranscript ?? 'pending';
  const edited = !!privateDoc?.editedAt;
  const snippets = uncertainSnippets(
    privateDoc?.rawTranscript,
    privateDoc?.uncertainSpans
  );
  const flagged = snippets.length > 0 || (privateDoc?.illegibleCount ?? 0) > 0;
  const newerScan = privateDoc?.newerScan;
  const ref = { sessionId, responseKey, questionId };

  const run = async (kind: Exclude<Busy, null>, fn: () => Promise<unknown>) => {
    setBusy(kind);
    setError(null);
    try {
      await fn();
      return true;
    } catch (err) {
      // A live transcription lease on the page refuses these actions for a moment.
      setError(
        isScanSuperseded(err)
          ? tp(kind === 'retry' ? 'errors.superseded' : 'errors.busy')
          : tp('errors.actionFailed')
      );
      return false;
    } finally {
      setBusy(null);
    }
  };

  const startEdit = () => {
    setDraft(
      answer.answer.includes(FIB_BLANK_SEP)
        ? // Fill in the blank: one line per blank, so an empty first or last blank keeps its place.
          answer.answer
            .split(FIB_BLANK_SEP)
            .map((s) => s.trim() || '[empty]')
            .join('\n')
        : answer.answer
          ? transcriptHtmlToEditText(answer.answer)
          : (privateDoc?.rawTranscript ?? '')
    );
    setError(null);
    setEditing(true);
  };

  const saveEdit = async () => {
    if (!actions) return;
    if (
      hasSnapshot &&
      !(await showConfirm(tp('confirmRewrite'), { variant: 'warning' }))
    )
      return;
    let confirmed = hasSnapshot;
    setBusy('save');
    setError(null);
    try {
      const send = () =>
        actions.updateTranscript({
          ...ref,
          text: draft,
          ...(answer.paperScanId ? { expectedScanId: answer.paperScanId } : {}),
          ...(confirmed ? { confirmSnapshotRewrite: true } : {}),
        });
      try {
        await send();
      } catch (err) {
        if (!needsSnapshotConfirm(err) || confirmed) throw err;
        if (!(await showConfirm(tp('confirmRewrite'), { variant: 'warning' })))
          return;
        confirmed = true;
        await send();
      }
      setEditing(false);
      onAnswerChanged?.();
    } catch (err) {
      setError(
        isScanSuperseded(err)
          ? tp('errors.superseded')
          : tp('errors.actionFailed')
      );
    } finally {
      setBusy(null);
    }
  };

  const applyNewScan = async () => {
    if (!actions) return;
    if (
      hasSnapshot &&
      !(await showConfirm(tp('confirmRewrite'), { variant: 'warning' }))
    )
      return;
    if (await run('newScan', () => actions.applyNewerScan(ref)))
      onAnswerChanged?.();
  };

  const chip =
    'inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xxs font-bold uppercase tracking-wider';
  const zoom = ZOOM_STEPS[zoomIdx];
  const markupReady = !!markupBox && !!shownUrl && !!imageSize;

  const imageBox = (
    <div
      ref={scrollRef}
      className="max-h-[50vh] overflow-auto rounded-sm border border-slate-200 bg-slate-100 p-3"
    >
      {(crop.kind === 'loading' || enhancing) && (
        <div
          role="status"
          className="flex h-32 items-center justify-center gap-2 text-xs font-semibold text-slate-500"
        >
          <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
          {tp('loading')}
        </div>
      )}
      {crop.kind === 'error' && (
        <div className="flex h-32 flex-col items-center justify-center gap-2 text-xs font-semibold text-slate-600">
          <span className="inline-flex items-center gap-1">
            <FileScan aria-hidden className="h-4 w-4" />
            {tp('unavailable')}
          </span>
          {!crop.permanent && (
            <Button /* no-tour-anchor: reloads the scan image */
              type="button"
              onClick={() => setReloadNonce((n) => n + 1)}
              variant="outline"
              textCase="sentence"
              size="xs"
            >
              <RotateCw aria-hidden className="h-3.5 w-3.5" />
              {tp('reload')}
            </Button>
          )}
        </div>
      )}
      {shownUrl && !markup && (
        <img
          src={shownUrl}
          alt={tp('cropAlt', { number: questionNumber })}
          style={{
            width: `${zoom * 100}%`,
            maxWidth: 'none',
          }}
          className="mx-auto block h-auto bg-white shadow-xs"
        />
      )}
      {shownUrl && markup && (
        <div
          className="relative mx-auto bg-white shadow-xs"
          style={{ width: `${zoom * 100}%`, maxWidth: 'none' }}
        >
          <img
            src={shownUrl}
            alt={tp('cropAlt', { number: questionNumber })}
            onLoad={(e) => {
              const img = e.currentTarget;
              if (img.naturalWidth > 0 && img.naturalHeight > 0)
                setImageSize({
                  width: img.naturalWidth,
                  height: img.naturalHeight,
                });
            }}
            draggable={false}
            className="block h-auto w-full"
          />
          {markupReady && markupBox && imageSize && (
            <PaperMarkupLayer
              editor={markupEditor}
              boxMm={markupBox.boxMm}
              image={imageSize}
              onActivity={markup.onActivity}
            />
          )}
        </div>
      )}
    </div>
  );

  return (
    <section
      ref={sectionRef}
      aria-label={tp('handwriting')}
      className={`flex flex-col gap-2 rounded-lg border border-slate-200 bg-white p-3${
        markup ? ' relative' : ''
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <SectionLabel as="h4" size="micro" tracking="wider" space="none">
          {tp('handwriting')}
        </SectionLabel>
        {status === 'pending' && (
          <span className={`${chip} bg-slate-100 text-slate-700`}>
            <Loader2 aria-hidden className="h-3 w-3 animate-spin" />
            {tp('state.pending')}
          </span>
        )}
        {status === 'failed' && (
          <span
            className={`${chip} bg-brand-red-lighter/50 text-brand-red-dark`}
          >
            <AlertCircle aria-hidden className="h-3 w-3" />
            {tp('state.failed')}
          </span>
        )}
        {status === 'over-quota' && (
          <span className={`${chip} bg-amber-100 text-amber-800`}>
            <AlertCircle aria-hidden className="h-3 w-3" />
            {tp('state.over-quota')}
          </span>
        )}
        {status === 'blank' && (
          <span className={`${chip} bg-slate-100 text-slate-700`}>
            {tp('state.blank')}
          </span>
        )}
        {status === 'image' && (
          <span className={`${chip} bg-slate-100 text-slate-700`}>
            {tp('state.image')}
          </span>
        )}
        {flagged && (
          <span className={`${chip} bg-amber-100 text-amber-800`}>
            <AlertTriangle aria-hidden className="h-3 w-3" />
            {tp('checkTranscript')}
          </span>
        )}
        {edited && (
          <span className={`${chip} bg-slate-100 text-slate-700`}>
            <Pencil aria-hidden className="h-3 w-3" />
            {tp('state.edited')}
          </span>
        )}
        <span className="ml-auto inline-flex items-center gap-0.5">
          {/* no-tour-anchor: per-answer viewer control in Results, like the zoom buttons */}
          <button
            type="button"
            onClick={() => {
              if (contrast) setEnhanced(null);
              setContrast(!contrast);
            }}
            disabled={crop.kind !== 'ready'}
            aria-pressed={contrast}
            aria-label={tp('contrast')}
            title={tp('contrast')}
            className={`touch-target-expand relative rounded-sm p-1 hover:bg-slate-100 disabled:opacity-30 ${
              contrast ? 'bg-slate-100 text-slate-800' : 'text-slate-500'
            }`}
          >
            <Contrast aria-hidden className="h-4 w-4" />
          </button>
          <button /* no-tour-anchor: zoom control on the scan, like Contrast */
            type="button"
            onClick={() => setZoomIdx((i) => Math.max(0, i - 1))}
            disabled={zoomIdx === 0 || crop.kind !== 'ready'}
            aria-label={tp('zoomOut')}
            title={tp('zoomOut')}
            className="touch-target-expand relative rounded-sm p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
          >
            <ZoomOut aria-hidden className="h-4 w-4" />
          </button>
          <button /* no-tour-anchor: zoom control on the scan, like Contrast */
            type="button"
            onClick={() => setZoomIdx(FIT_IDX)}
            disabled={zoomIdx === FIT_IDX || crop.kind !== 'ready'}
            aria-label={tp('zoomFit')}
            title={tp('zoomFit')}
            className="touch-target-expand relative rounded-sm p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
          >
            <Maximize2 aria-hidden className="h-4 w-4" />
          </button>
          <button /* no-tour-anchor: zoom control on the scan, like Contrast */
            type="button"
            onClick={() =>
              setZoomIdx((i) => Math.min(ZOOM_STEPS.length - 1, i + 1))
            }
            disabled={
              zoomIdx === ZOOM_STEPS.length - 1 || crop.kind !== 'ready'
            }
            aria-label={tp('zoomIn')}
            title={tp('zoomIn')}
            className="touch-target-expand relative rounded-sm p-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30"
          >
            <ZoomIn aria-hidden className="h-4 w-4" />
          </button>
        </span>
      </div>

      {markup ? (
        <>
          {markup.earlierScan && (
            <EarlierScanNotice
              editor={markupEditor}
              onLooksRight={markup.earlierScan.onLooksRight}
            />
          )}
          {markup.notice}
          <div
            className="flex flex-col gap-2"
            onKeyDown={(e) => handleMarkupKey(markupEditor, e)}
            onPointerDownCapture={markup.onActivity}
          >
            <PaperMarkupToolbar
              editor={markupEditor}
              saved={markup.savedComments}
              ready={markupReady}
              disabledReason={
                markup.box.status === 'unavailable'
                  ? tp('markup.unavailable')
                  : undefined
              }
              needsScore={markup.needsScore}
            />
            {imageBox}
          </div>
          {markupBox && <MarkupCommentList editor={markupEditor} />}
          {markupReady && (
            <MarkupPopovers
              editor={markupEditor}
              containerRef={sectionRef}
              scrollRef={scrollRef}
              saved={markup.savedComments}
            />
          )}
        </>
      ) : (
        imageBox
      )}

      {archive?.archiveStatus === 'awaiting-drive' && onConnectDrive && (
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-600">
          <HardDrive aria-hidden className="h-3.5 w-3.5" />
          {tp('awaitingDrive')}
          <Button
            type="button"
            onClick={onConnectDrive}
            {...tourTypeAttr('quiz-grading.paper-connect-drive', 'quiz')}
            variant="outline"
            textCase="sentence"
            size="xs"
          >
            {tp('connectDrive')}
          </Button>
        </div>
      )}

      {snippets.length > 0 && !edited && (
        <ul aria-label={tp('checkTranscript')} className="flex flex-col gap-1">
          {snippets.map((s, i) => (
            <li key={i} className="text-xs text-slate-600">
              {s.before}
              <mark className="rounded-sm bg-amber-200 px-0.5 text-amber-950">
                {s.flagged}
              </mark>
              {s.after}
            </li>
          ))}
        </ul>
      )}

      {actions && !editing && (
        <div className="flex flex-wrap items-center gap-2">
          {(status === 'failed' || status === 'over-quota') && (
            <Button
              type="button"
              disabled={busy !== null}
              onClick={() => void run('retry', () => actions.retry(ref))}
              {...tourTypeAttr('quiz-grading.paper-retry', 'quiz')}
              variant="outline"
              textCase="sentence"
              size="xs"
            >
              {busy === 'retry' ? (
                <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RotateCw aria-hidden className="h-3.5 w-3.5" />
              )}
              {tp('retry')}
            </Button>
          )}
          {status === 'blank' && (
            <Button
              type="button"
              disabled={busy !== null}
              {...tourTypeAttr('quiz-grading.paper-transcribe-blank', 'quiz')}
              onClick={() =>
                void run('transcribe', () => actions.transcribeBlank(ref))
              }
              variant="outline"
              textCase="sentence"
              size="xs"
            >
              {busy === 'transcribe' && (
                <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
              )}
              {tp('transcribeBlank')}
            </Button>
          )}
          {newerScan && (
            <Button
              type="button"
              disabled={busy !== null}
              onClick={() => void applyNewScan()}
              {...tourTypeAttr('quiz-grading.paper-use-new-scan', 'quiz')}
              variant="outline"
              textCase="sentence"
              size="xs"
            >
              {busy === 'newScan' && (
                <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
              )}
              {tp('useNewScan')}
            </Button>
          )}
          {status !== 'blank' && (
            <Button
              type="button"
              disabled={busy !== null}
              onClick={startEdit}
              {...tourTypeAttr('quiz-grading.paper-edit-transcript', 'quiz')}
              variant="outline"
              textCase="sentence"
              size="xs"
            >
              <Pencil aria-hidden className="h-3.5 w-3.5" />
              {tp('edit')}
            </Button>
          )}
        </div>
      )}

      {actions && editing && (
        <div className="flex flex-col gap-2">
          <SectionLabel size="micro" tracking="wider" block={false}>
            {tp('transcriptLabel')}
            <textarea
              value={draft}
              {...tourTypeAttr('quiz-grading.paper-transcript', 'quiz')}
              onChange={(e) => setDraft(e.target.value)}
              rows={6}
              className="mt-1 block w-full rounded-lg border border-slate-300 p-2 text-sm font-normal normal-case tracking-normal text-slate-900 focus:border-brand-blue-primary focus:outline-hidden"
            />
          </SectionLabel>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              disabled={busy !== null || !draft.trim()}
              onClick={() => void saveEdit()}
              {...tourTypeAttr('quiz-grading.paper-save', 'quiz')}
              textCase="sentence"
              size="xs"
            >
              {busy === 'save' && (
                <Loader2 aria-hidden className="h-3.5 w-3.5 animate-spin" />
              )}
              {tp('save')}
            </Button>
            <Button
              type="button"
              disabled={busy !== null}
              onClick={() => setEditing(false)}
              {...tourTypeAttr('quiz-grading.paper-cancel', 'quiz')}
              variant="outline"
              textCase="sentence"
              size="xs"
            >
              {tp('cancel')}
            </Button>
          </div>
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-lg bg-brand-red-lighter/40 px-3 py-2 text-xs font-bold text-brand-red-dark"
        >
          {error}
        </p>
      )}
    </section>
  );
};

export default PaperCropPanel;
