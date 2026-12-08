import { Button } from '@/components/common/Button';
import React, {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Check,
  Hourglass,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Square,
} from 'lucide-react';
import type { RecordingConfig, ResponseArtifact } from '@/types';
import {
  useAudioRecording,
  type AudioRecordingDeps,
  type AudioTake,
} from '@/hooks/useAudioRecording';
import {
  recordingReviewEnabled,
  takesRemaining,
} from '@/config/quizRecordingDefaults';
import {
  hasRecoverableContent,
  type TakeRecoveryStore,
} from '@/utils/takeRecoveryStore';
import {
  RecordingConsentNotice,
  RecordingNoticeReminder,
} from './RecordingConsentNotice';
import { NoticeReminderOverlay } from './NoticeReminderOverlay';
import { TakeReviewPlayer } from './TakeReviewPlayer';
import { formatClock } from './formatClock';
import { registerActiveTake } from './activeTake';
import { useRedoCount } from './useRedoCount';
import { tourAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';

export type CommitState = 'idle' | 'committing' | 'retrying' | 'archive-failed';

export interface AudioResponseCaptureProps {
  config: RecordingConfig;
  /** Committed takes already on the response for this question. */
  takesCommitted: number;
  /** Notice acknowledgment for this assignment; null until the student acks. */
  noticeAckedAt: number | null;
  onAcknowledgeNotice: () => void;
  /** False when an admin turned the recording notice off. */
  noticeRequired?: boolean;
  /** Resolves once the take is written; rejects to surface the failed state. */
  onCommit: (take: AudioTake) => Promise<void>;
  /** Re-sends the failed take's own artifact; absent when the bytes are gone. */
  onRetryUpload?: () => Promise<void>;
  onPrepExpired?: (expiry: RecordingConfig['prepExpiry']) => void;
  onCaptureUnavailable?: () => void;
  /** Archive state of the most recent committed take, for "not yet submitted". */
  latestArtifact?: ResponseArtifact;
  /** Prep expiry already closed this slot; the recorder must stay locked. */
  slotClosed?: boolean;
  /** The live (teacher-paced) quiz shell is dark; the self-paced one is light. */
  light?: boolean;
  /** Local copy of the running take, offered back after a crash or reload (D17). */
  recovery?: { store: TakeRecoveryStore; key: string };
  /** Injected by tests and the DEV harness only. */
  recorderDeps?: AudioRecordingDeps;
  /** Forced state for the DEV harness; never set in the app. */
  commitStateOverride?: CommitState;
}

const cardClass = (light: boolean) =>
  `rounded-3xl border p-6 shadow-xs backdrop-blur-xs ${
    light ? 'border-slate-200 bg-white/90' : 'border-slate-700 bg-slate-800/60'
  }`;
const primaryBtn =
  'inline-flex items-center justify-center gap-2 rounded-2xl px-5 py-3 text-sm font-bold transition focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-60';

export const AudioResponseCapture: React.FC<AudioResponseCaptureProps> = ({
  config,
  takesCommitted,
  noticeAckedAt,
  onAcknowledgeNotice,
  noticeRequired = true,
  onCommit,
  onRetryUpload,
  onPrepExpired,
  onCaptureUnavailable,
  latestArtifact,
  slotClosed = false,
  light = true,
  recovery,
  recorderDeps,
  commitStateOverride,
}) => {
  const { t } = useTranslation();
  const cardCls = cardClass(light);
  const headingCls = light ? 'text-slate-900' : 'text-white';
  const bodyCls = light ? 'text-slate-700' : 'text-slate-300';
  const mutedCls = light ? 'text-slate-600' : 'text-slate-300';
  const labelCls = light ? 'text-slate-500' : 'text-slate-300';
  const panelCls = light ? 'bg-slate-50' : 'bg-slate-900/40';
  const numeralCls = light ? 'text-slate-900' : 'text-white';
  const [showNotice, setShowNotice] = useState(false);
  const [localCommitState, setCommitState] = useState<CommitState>('idle');
  const commitState = commitStateOverride ?? localCommitState;

  const acknowledged = !noticeRequired || noticeAckedAt !== null;
  // Every recording is an attempt; a redo throws the last one away (Paul 2026-10-14).
  const [redos, addRedo] = useRedoCount(recovery?.key, takesCommitted);
  const attemptsUsed = takesCommitted + redos;
  const remaining = takesRemaining(config, attemptsUsed);
  // Nothing turned in yet always leaves one recording, so redos alone never lock the student out.
  const takeBudgetReached =
    remaining !== null && remaining <= 0 && takesCommitted > 0;
  const canRedoInReview = remaining === null || remaining > 1;
  const [submitted, setSubmitted] = useState<{
    url: string;
    durationMs: number;
  } | null>(null);
  const submittedUrlRef = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (submittedUrlRef.current) URL.revokeObjectURL(submittedUrlRef.current);
    },
    []
  );

  const reviewOn = recordingReviewEnabled(config);

  const commitInFlightRef = useRef<Promise<void> | null>(null);
  const commitTake = useCallback(
    (take: AudioTake) => {
      setCommitState('committing');
      const run = (async () => {
        try {
          await onCommit(take);
          if (submittedUrlRef.current)
            URL.revokeObjectURL(submittedUrlRef.current);
          const url = URL.createObjectURL(take.blob);
          submittedUrlRef.current = url;
          setSubmitted({ url, durationMs: take.durationMs });
          setCommitState('idle');
        } catch {
          setCommitState('archive-failed');
        } finally {
          commitInFlightRef.current = null;
        }
      })();
      commitInFlightRef.current = run;
      return run;
    },
    [onCommit]
  );

  const recorder = useAudioRecording({
    config,
    enabled: acknowledged && !takeBudgetReached && !slotClosed,
    onPrepExpired,
    onCaptureUnavailable,
    // D5: with review off, a finished take commits the moment the recorder hands it over.
    onTakeReady: reviewOn ? undefined : (take) => void commitTake(take),
    deps: recorderDeps,
    recovery,
  });

  const { phase, commit, restore, discard } = recorder;
  const [recoveredTake, setRecoveredTake] = useState(false);

  const handleCommit = useCallback(async () => {
    if (commitInFlightRef.current) return commitInFlightRef.current;
    setRecoveredTake(false);
    const take = commit();
    if (!take) return;
    return commitTake(take);
  }, [commit, commitTake]);

  const handleRedo = useCallback(() => {
    setRecoveredTake(false);
    addRedo();
    discard();
  }, [addRedo, discard]);

  const canRecover = acknowledged && !takeBudgetReached && !slotClosed;
  const checkedRecoveryKeyRef = useRef<string | null>(null);
  const restoreRecovered = useEffectEvent((take: AudioTake) => {
    if (!restore(take)) return;
    if (reviewOn) {
      setRecoveredTake(true);
      return;
    }
    const restored = commit(take);
    if (restored) void commitTake(restored);
  });

  // Reopening the question offers back a take a crash or reload interrupted.
  useEffect(() => {
    if (!recovery || !canRecover) return;
    if (checkedRecoveryKeyRef.current === recovery.key) return;
    let cancelled = false;
    const now = Date.now();
    recovery.store
      .removeExpired(now)
      .catch(() => undefined)
      .then(() => recovery.store.load(recovery.key, now))
      .then((saved) => {
        if (cancelled) return;
        checkedRecoveryKeyRef.current = recovery.key;
        if (!saved || !hasRecoverableContent(saved)) return;
        const blob = new Blob(saved.chunks, { type: saved.mimeType });
        if (blob.size === 0) return;
        restoreRecovered({
          blob,
          mimeType: saved.mimeType,
          durationMs: Math.max(0, saved.updatedAt - saved.startedAt),
          micState: 'on',
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [canRecover, recovery]);

  // D16: a cutoff stops the running take and commits it before its rule runs.
  const phaseRef = useRef(phase);
  const handleCommitRef = useRef(handleCommit);
  const stopRef = useRef(recorder.stop);
  const takeStoppedRef = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    phaseRef.current = phase;
    handleCommitRef.current = handleCommit;
    stopRef.current = recorder.stop;
  });
  useEffect(() => {
    if (phase === 'recording') return;
    takeStoppedRef.current?.();
    takeStoppedRef.current = null;
  }, [phase]);
  useEffect(
    () =>
      registerActiveTake({
        commitNow: async () => {
          if (commitInFlightRef.current) return commitInFlightRef.current;
          if (phaseRef.current === 'recording') {
            await new Promise<void>((resolve) => {
              takeStoppedRef.current = resolve;
              stopRef.current();
            });
          }
          // Review off: the stop already handed the take to commitTake.
          if (commitInFlightRef.current) return commitInFlightRef.current;
          if (phaseRef.current !== 'reviewing') return;
          await handleCommitRef.current();
        },
      }),
    []
  );

  const retryBtnRef = useRef<HTMLButtonElement>(null);
  const statusBannerRef = useRef<HTMLDivElement>(null);
  const reminderRef = useRef<HTMLButtonElement>(null);
  const focusAfterRetryRef = useRef<'retry' | 'banner' | null>(null);

  // "Try again" unmounts itself; focus must not fall to <body>.
  useEffect(() => {
    const target = focusAfterRetryRef.current;
    if (!target) return;
    focusAfterRetryRef.current = null;
    (target === 'retry' ? retryBtnRef : statusBannerRef).current?.focus();
  }, [commitState]);

  const handleRetryUpload = useCallback(async () => {
    if (!onRetryUpload) return;
    setCommitState('retrying');
    try {
      await onRetryUpload();
      focusAfterRetryRef.current = 'banner';
      setCommitState('idle');
    } catch {
      focusAfterRetryRef.current = 'retry';
      setCommitState('archive-failed');
    }
  }, [onRetryUpload]);

  const takeLabel = useMemo(() => {
    if (config.takeLimit == null)
      return t('quizMediaResponse.capture.takeUnlimited', {
        n: attemptsUsed + 1,
      });
    return t('quizMediaResponse.capture.takeOf', {
      n: Math.min(attemptsUsed + 1, config.takeLimit),
      total: config.takeLimit,
    });
  }, [config.takeLimit, t, attemptsUsed]);

  // A closed slot outranks everything: no notice, no mic, no controls.
  if (slotClosed) {
    return (
      <section className={cardCls} aria-live="polite">
        <div className="flex items-start gap-3">
          <span
            aria-hidden
            className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
              light
                ? 'bg-slate-100 text-slate-500'
                : 'bg-slate-700 text-slate-300'
            }`}
          >
            <Hourglass className="h-5 w-5" />
          </span>
          <div>
            <h3 className={`text-lg font-bold ${headingCls}`}>
              {t('quizMediaResponse.capture.windowClosedTitle')}
            </h3>
            <p className={`mt-1 text-sm leading-relaxed ${bodyCls}`}>
              {t('quizMediaResponse.capture.windowClosedBody')}
            </p>
          </div>
        </div>
      </section>
    );
  }

  // Tennessen notice comes first — the mic is never probed before it.
  if (!acknowledged) {
    return (
      <RecordingConsentNotice
        light={light}
        onAcknowledge={onAcknowledgeNotice}
      />
    );
  }

  if (phase === 'capture-unavailable') {
    return (
      <section className={cardCls} aria-live="polite">
        <div className="flex items-start gap-3">
          <span
            aria-hidden
            className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
              light
                ? 'bg-amber-100 text-amber-700'
                : 'bg-amber-500/20 text-amber-300'
            }`}
          >
            <MicOff className="h-5 w-5" />
          </span>
          <div>
            <h3 className={`text-lg font-bold ${headingCls}`}>
              {t('quizMediaResponse.unavailable.title')}
            </h3>
            <p className={`mt-1 text-sm leading-relaxed ${bodyCls}`}>
              {t('quizMediaResponse.unavailable.body')}
            </p>
          </div>
        </div>
      </section>
    );
  }

  const archivePending =
    (latestArtifact?.uploadState === 'pending' &&
      commitState !== 'archive-failed') ||
    commitState === 'committing' ||
    commitState === 'retrying';
  const archiveFailed =
    !archivePending &&
    (latestArtifact?.uploadState === 'failed' ||
      commitState === 'archive-failed');

  return (
    <>
      <section className={cardCls}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span
              aria-hidden
              className={`flex h-9 w-9 items-center justify-center rounded-2xl ${
                light
                  ? 'bg-brand-blue-primary/10 text-brand-blue-primary'
                  : 'bg-brand-blue-light/25 text-brand-blue-lighter'
              }`}
            >
              <Mic className="h-4 w-4" />
            </span>
            <div>
              <p className={`text-sm font-bold ${headingCls}`}>
                {t('quizMediaResponse.capture.title')}
              </p>
              <p className={`text-xs ${mutedCls}`}>
                {takeLabel} ·{' '}
                {t('quizMediaResponse.capture.limitHint', {
                  seconds: config.limitSeconds,
                })}
              </p>
            </div>
          </div>
          {noticeRequired && (
            <RecordingNoticeReminder
              ref={reminderRef}
              light={light}
              disabled={phase === 'recording'}
              onOpen={() => setShowNotice(true)}
            />
          )}
        </div>

        <div className="mt-5">
          {phase === 'prep' && (
            <div
              className={`flex flex-col items-center gap-2 rounded-2xl py-8 ${panelCls}`}
            >
              <SectionLabel
                as="p"
                size="xs"
                tone={light ? 'muted' : 'onDarkSlate'}
                space="none"
              >
                {t('quizMediaResponse.capture.prepLabel')}
              </SectionLabel>
              <p
                className={`font-mono text-4xl font-bold tabular-nums ${numeralCls}`}
                aria-live="off"
              >
                {formatClock(recorder.prepSecondsLeft ?? config.prepSeconds)}
              </p>
              <p className={`max-w-sm text-center text-sm ${mutedCls}`}>
                {t('quizMediaResponse.capture.prepBody')}
              </p>
            </div>
          )}

          {phase === 'requesting-permission' && (
            <div
              className={`flex flex-col items-center gap-2 rounded-2xl py-8 ${panelCls}`}
            >
              <Loader2
                aria-hidden
                className={`h-6 w-6 animate-spin ${labelCls}`}
              />
              <p className={`text-sm ${mutedCls}`}>
                {t('quizMediaResponse.capture.requestingMic')}
              </p>
            </div>
          )}

          {phase === 'recording' && (
            <div
              className={`flex flex-col items-center gap-2 rounded-2xl py-8 ${
                recorder.wrapUpWarning
                  ? light
                    ? 'bg-red-50'
                    : 'bg-red-500/15'
                  : panelCls
              }`}
              role="status"
              aria-live="polite"
            >
              <p
                className={`flex items-center gap-2 text-xs font-bold uppercase tracking-widest ${
                  light ? 'text-red-600' : 'text-red-300'
                }`}
              >
                {/* Static dot, not a pulse: unmistakable without looping motion. */}
                <span
                  aria-hidden
                  className={`inline-block h-3 w-3 rounded-full ring-4 ${
                    light
                      ? 'bg-red-600 ring-red-600/20'
                      : 'bg-red-400 ring-red-400/25'
                  }`}
                />
                {t('quizMediaResponse.capture.recordingLabel')}
              </p>
              <p
                className={`font-mono text-5xl font-bold tabular-nums ${numeralCls}`}
                aria-live="off"
              >
                {formatClock(recorder.recordSecondsLeft ?? config.limitSeconds)}
              </p>
              <p
                className={`text-sm font-semibold ${
                  light ? 'text-red-700' : 'text-red-200'
                }`}
              >
                {recorder.wrapUpWarning
                  ? t('quizMediaResponse.capture.wrapUp', {
                      seconds: config.limitSeconds,
                    })
                  : t('quizMediaResponse.capture.recordingHint', {
                      seconds: config.limitSeconds,
                    })}
              </p>
            </div>
          )}

          {phase === 'reviewing' && recorder.takeUrl && (
            <div className={`rounded-2xl p-4 ${panelCls}`}>
              <SectionLabel
                as="p"
                size="xs"
                tone={light ? 'muted' : 'onDarkSlate'}
                space="none"
              >
                {recoveredTake
                  ? t('quizMediaResponse.capture.recoveredLabel')
                  : t('quizMediaResponse.capture.reviewLabel')}
              </SectionLabel>
              {/* Local object URL — reviewing touches no network and no Firestore. */}
              <TakeReviewPlayer
                key={recorder.takeUrl}
                src={recorder.takeUrl}
                durationMs={recorder.take?.durationMs ?? 0}
                light={light}
              />
              <p className={`mt-2 text-sm ${mutedCls}`}>
                {recoveredTake
                  ? t('quizMediaResponse.capture.recoveredBody')
                  : t('quizMediaResponse.capture.reviewBody')}
              </p>
            </div>
          )}

          {phase === 'armed' && takesCommitted > 0 && (
            <div className={`rounded-2xl p-4 ${panelCls}`}>
              <p
                className={`flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest ${
                  light ? 'text-emerald-700' : 'text-emerald-300'
                }`}
              >
                <Check aria-hidden className="h-3.5 w-3.5" />
                {t('quizMediaResponse.capture.submittedLabel')}
              </p>
              {submitted && (
                <TakeReviewPlayer
                  key={submitted.url}
                  src={submitted.url}
                  durationMs={submitted.durationMs}
                  light={light}
                />
              )}
            </div>
          )}

          {phase === 'armed' && takesCommitted === 0 && !takeBudgetReached && (
            <div
              className={`flex flex-col items-center gap-2 rounded-2xl py-8 ${panelCls}`}
            >
              <p className={`text-sm ${mutedCls}`}>
                {t('quizMediaResponse.capture.armedBody', {
                  seconds: config.limitSeconds,
                })}
              </p>
            </div>
          )}
        </div>

        {(archivePending || archiveFailed) && (
          <div
            ref={statusBannerRef}
            tabIndex={-1}
            className={`mt-4 rounded-2xl p-3 text-sm focus:outline-solid focus:outline-2 focus:outline-offset-2 focus:outline-slate-400 ${
              archiveFailed
                ? light
                  ? 'bg-amber-50 text-amber-800'
                  : 'bg-amber-500/15 text-amber-200'
                : light
                  ? 'bg-slate-100 text-slate-700'
                  : 'bg-slate-900/50 text-slate-300'
            }`}
            role="status"
            aria-live="polite"
          >
            <p className="flex items-start gap-2">
              {archiveFailed ? (
                <AlertTriangle
                  aria-hidden
                  className="mt-0.5 h-4 w-4 shrink-0"
                />
              ) : (
                <Loader2
                  aria-hidden
                  className="mt-0.5 h-4 w-4 shrink-0 animate-spin"
                />
              )}
              {archiveFailed
                ? onRetryUpload
                  ? t('quizMediaResponse.capture.notSubmittedFailed')
                  : t('quizMediaResponse.capture.notSubmittedFailedFinal')
                : t('quizMediaResponse.capture.notSubmittedPending')}
            </p>
            {archiveFailed && onRetryUpload && (
              <button
                {...tourAttr('student.quiz.recording-retry-upload')}
                ref={retryBtnRef}
                type="button"
                onClick={() => void handleRetryUpload()}
                className={`${primaryBtn} mt-3 border outline-amber-500 ${
                  light
                    ? 'border-amber-300 bg-white text-amber-900 hover:bg-amber-100'
                    : 'border-amber-400/40 bg-slate-800 text-amber-100 hover:bg-slate-700'
                }`}
              >
                <RotateCcw aria-hidden className="h-4 w-4" />
                {t('quizMediaResponse.capture.retryUpload')}
              </button>
            )}
          </div>
        )}

        <div className="mt-5 flex flex-wrap gap-3">
          {phase === 'armed' && !takeBudgetReached && (
            <Button
              {...tourAttr('student.quiz.recording-start')}
              type="button"
              onClick={() => void recorder.start()}
              variant="danger-solid"
              textCase="sentence"
              size="lg"
              shape="xl"
              className="outline-brand-red-primary"
            >
              {takesCommitted > 0 ? (
                <RotateCcw aria-hidden className="h-4 w-4" />
              ) : (
                <Mic aria-hidden className="h-4 w-4" />
              )}
              {takesCommitted > 0
                ? t('quizMediaResponse.capture.redo')
                : t('quizMediaResponse.capture.record')}
            </Button>
          )}

          {phase === 'recording' && (
            <button
              {...tourAttr('student.quiz.recording-stop')}
              type="button"
              onClick={recorder.stop}
              className={`${primaryBtn} ${
                light
                  ? 'bg-slate-900 text-white outline-slate-900 hover:bg-slate-800'
                  : 'bg-slate-100 text-slate-900 outline-slate-200 hover:bg-white'
              }`}
            >
              <Square aria-hidden className="h-4 w-4" />
              {reviewOn
                ? t('quizMediaResponse.capture.stop')
                : t('quizMediaResponse.capture.stopAndSubmit')}
            </button>
          )}

          {phase === 'reviewing' && (
            <>
              <Button
                {...tourAttr('student.quiz.recording-submit')}
                type="button"
                onClick={() => void handleCommit()}
                disabled={commitState === 'committing'}
                textCase="sentence"
                size="lg"
                shape="xl"
                className="outline-brand-blue-primary"
              >
                {commitState === 'committing' ? (
                  <Loader2 aria-hidden className="h-4 w-4 animate-spin" />
                ) : (
                  <Check aria-hidden className="h-4 w-4" />
                )}
                {t('quizMediaResponse.capture.commit')}
              </Button>
              {canRedoInReview && (
                <button
                  {...tourAttr('student.quiz.recording-redo')}
                  type="button"
                  onClick={handleRedo}
                  disabled={commitState === 'committing'}
                  className={`${primaryBtn} border outline-slate-400 ${
                    light
                      ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      : 'border-slate-600 bg-slate-800 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  <RotateCcw aria-hidden className="h-4 w-4" />
                  {t('quizMediaResponse.capture.redo')}
                </button>
              )}
            </>
          )}
        </div>
      </section>
      {showNotice && (
        <NoticeReminderOverlay
          light={light}
          onClose={() => {
            setShowNotice(false);
            reminderRef.current?.focus();
          }}
        />
      )}
    </>
  );
};
