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
import { Spinner } from '@/components/common/Spinner';

export type CommitState =
  'idle' | 'committing' | 'retrying' | 'archive-failed' | 'not-saved';

export interface AudioResponseCaptureProps {
  config: RecordingConfig;
  takesCommitted: number;
  noticeAckedAt: number | null;
  onAcknowledgeNotice: () => void;
  noticeRequired?: boolean;
  onCommit: (take: AudioTake, onSaved: () => void) => Promise<void>;
  onRetryUpload?: () => Promise<void>;
  onPrepExpired?: (expiry: RecordingConfig['prepExpiry']) => void;
  onCaptureUnavailable?: () => void;
  latestArtifact?: ResponseArtifact;
  slotClosed?: boolean;
  light?: boolean;
  recovery?: { store: TakeRecoveryStore; key: string };
  recorderDeps?: AudioRecordingDeps;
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
  const [redos, addRedo] = useRedoCount(recovery?.key, takesCommitted);
  const attemptsUsed = takesCommitted + redos;
  const remaining = takesRemaining(config, attemptsUsed);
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

  const commitsInFlightRef = useRef(new Map<AudioTake, Promise<boolean>>());
  const savedTakesRef = useRef(new WeakSet<AudioTake>());
  const releaseTakeRef = useRef<(take: AudioTake) => void>(() => undefined);
  const commitTake = useCallback(
    (take: AudioTake) => {
      setCommitState('committing');
      const run = (async () => {
        let saved = false;
        const markSaved = () => {
          if (saved) return;
          saved = true;
          savedTakesRef.current.add(take);
          releaseTakeRef.current(take);
        };
        try {
          await onCommit(take, markSaved);
          markSaved();
          if (submittedUrlRef.current)
            URL.revokeObjectURL(submittedUrlRef.current);
          const url = URL.createObjectURL(take.blob);
          submittedUrlRef.current = url;
          setSubmitted({ url, durationMs: take.durationMs });
          setCommitState('idle');
        } catch {
          setCommitState(saved ? 'archive-failed' : 'not-saved');
        } finally {
          commitsInFlightRef.current.delete(take);
        }
        return saved;
      })();
      commitsInFlightRef.current.set(take, run);
      return run;
    },
    [onCommit]
  );

  const recorder = useAudioRecording({
    config,
    enabled: acknowledged && !takeBudgetReached && !slotClosed,
    onPrepExpired,
    onCaptureUnavailable,
    onTakeReady: reviewOn ? undefined : (take) => void commitTake(take),
    holdTake: true,
    deps: recorderDeps,
    recovery,
  });

  const { phase, take: heldTake, commit, restore, discard } = recorder;
  const [recoveredTake, setRecoveredTake] = useState(false);
  useLayoutEffect(() => {
    releaseTakeRef.current = (take) => {
      setRecoveredTake(false);
      commit(take);
    };
  });

  const handleCommit = useCallback(async (): Promise<boolean> => {
    if (!heldTake) return true;
    const inFlight = commitsInFlightRef.current.get(heldTake);
    if (inFlight) return inFlight;
    if (savedTakesRef.current.has(heldTake)) return true;
    return commitTake(heldTake);
  }, [commitTake, heldTake]);

  const handleRedo = useCallback(() => {
    setRecoveredTake(false);
    setCommitState('idle');
    addRedo();
    discard();
  }, [addRedo, discard]);

  const canRecover = acknowledged && !slotClosed;
  const checkedRecoveryKeyRef = useRef<string | null>(null);
  const restoreRecovered = useEffectEvent((take: AudioTake) => {
    if (take.takeId && take.takeId === latestArtifact?.id) {
      void commitTake(take);
      return;
    }
    if (takeBudgetReached) return;
    if (!restore(take)) return;
    if (reviewOn) {
      setRecoveredTake(true);
      return;
    }
    void commitTake(take);
  });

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
          ...(saved.takeId ? { takeId: saved.takeId } : {}),
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [canRecover, recovery]);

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
          if (phaseRef.current === 'recording') {
            await new Promise<void>((resolve) => {
              takeStoppedRef.current = resolve;
              stopRef.current();
            });
          }
          if (phaseRef.current === 'reviewing') void handleCommitRef.current();
          const results = await Promise.all(
            commitsInFlightRef.current.values()
          );
          return results.every(Boolean);
        },
      }),
    []
  );

  const retryBtnRef = useRef<HTMLButtonElement>(null);
  const statusBannerRef = useRef<HTMLDivElement>(null);
  const reminderRef = useRef<HTMLButtonElement>(null);
  const focusAfterRetryRef = useRef<'retry' | 'banner' | null>(null);

  useEffect(() => {
    const target = focusAfterRetryRef.current;
    if (!target) return;
    focusAfterRetryRef.current = null;
    (target === 'retry' ? retryBtnRef : statusBannerRef).current?.focus();
  }, [commitState]);

  const handleRetryUpload = useCallback(async () => {
    if (commitState === 'not-saved') {
      await handleCommit();
      return;
    }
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
  }, [commitState, handleCommit, onRetryUpload]);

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

  const notSaved = commitState === 'not-saved';
  const canRetry = notSaved || !!onRetryUpload;
  const sendingWithoutReview = !reviewOn && commitState === 'committing';
  const reviewing = phase === 'reviewing' && !sendingWithoutReview;
  const archivePending =
    (latestArtifact?.uploadState === 'pending' &&
      commitState !== 'archive-failed' &&
      !notSaved) ||
    commitState === 'committing' ||
    commitState === 'retrying';
  const archiveFailed =
    !archivePending &&
    (latestArtifact?.uploadState === 'failed' ||
      commitState === 'archive-failed' ||
      notSaved);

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
              <Spinner size="ml" className={labelCls} />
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

          {reviewing && recorder.takeUrl && (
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
                <Spinner size="sm" className="mt-0.5 shrink-0" />
              )}
              {archiveFailed
                ? canRetry
                  ? t('quizMediaResponse.capture.notSubmittedFailed')
                  : t('quizMediaResponse.capture.notSubmittedFailedFinal')
                : t('quizMediaResponse.capture.notSubmittedPending')}
            </p>
            {archiveFailed && canRetry && (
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

          {reviewing && (
            <>
              {!notSaved && (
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
                    <Spinner size="sm" />
                  ) : (
                    <Check aria-hidden className="h-4 w-4" />
                  )}
                  {t('quizMediaResponse.capture.commit')}
                </Button>
              )}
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
