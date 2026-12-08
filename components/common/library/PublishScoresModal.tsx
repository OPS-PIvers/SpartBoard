/**
 * PublishScoresModal — teacher-facing modal that controls what each
 * student sees on the `/my-assignments` Completed review screen for a
 * given assignment.
 *
 * Reached from the archive tab's per-assignment kebab → "Publish Scores".
 * The four levels map to the assignment's score-visibility union (Quiz
 * and Video Activity define structurally identical unions):
 *
 *   - none: scores are hidden from students (default / unpublish path).
 *   - score-only: students see their final percentage score.
 *   - score-and-responses: above + each of their answers tagged
 *     correct / incorrect.
 *   - score-responses-and-answers: above + the canonical correct answer
 *     for every question.
 *
 * The modal is purely a level-picker — the actual publish work
 * (computing scores, writing per-response `isCorrect` and answer keys,
 * mirroring the visibility flag) is done by
 * the caller's `publishAssignmentScores` hook.
 */

import React, { useEffect, useState } from 'react';
import { AlertTriangle, EyeOff, Gauge, Loader2, X } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { tourAttr } from '@/config/tourAnchors';
import { handleRadioGroupKeyDown } from '@/components/common/radioGroupKeyNav';
import {
  PUBLISH_LEVEL_OPTIONS,
  WRITTEN_RETURN_OPTIONS,
} from './publishScoreLevels';
import { ResultsProtectionFieldset } from './ResultsProtectionFieldset';
import {
  RESULTS_PROTECTION_DEFAULTS,
  type GuidedLearningScoreVisibility,
  type QuizScoreVisibility,
  type ResultsProtection,
  type VideoActivityScoreVisibility,
  type WrittenReturnMode,
} from '@/types';
import { DEFAULT_WRITTEN_RETURN_MODE } from '@/utils/paperWritten';
import { SectionLabel } from '@/components/common/SectionLabel';

/** Quiz-only: how handwritten paper answers return to students (D37). */
export interface PublishWrittenReturnConfig {
  initialMode?: WrittenReturnMode;
  /** Counts transcripts still pending so the modal can warn before publishing (D39). */
  loadPendingCount?: () => Promise<number>;
}

/**
 * Score-visibility level. Quiz, VA, and GL all define the same
 * string-literal union; any of them resolves to the same shape at the
 * call site.
 */
export type PublishScoresVisibility =
  | QuizScoreVisibility
  | VideoActivityScoreVisibility
  | GuidedLearningScoreVisibility;

interface PublishScoresModalProps {
  /** Assignment title — sub-line so the teacher knows which assignment they're publishing. */
  assignmentTitle: string;
  /** Currently-published level (or 'none' / undefined when nothing is published yet). */
  currentVisibility: PublishScoresVisibility | undefined;
  /** Level to open on when nothing is published yet, such as the assign-time on-submit level. */
  suggestedVisibility?: PublishScoresVisibility;
  onClose: () => void;
  onConfirm: (
    visibility: PublishScoresVisibility,
    protection?: ResultsProtection,
    writtenReturnMode?: WrittenReturnMode
  ) => Promise<void> | void;
  /**
   * When true, render the anti-screenshot protection fieldset (watermark +
   * tab-switch warning) below the visibility picker.
   */
  showProtection?: boolean;
  /**
   * Initial protection state. Caller (Quiz Widget) pre-fills this from
   * `appSettings.lastResultsProtection ?? RESULTS_PROTECTION_DEFAULTS` so
   * the teacher's last choice is remembered across publishes.
   */
  initialProtection?: ResultsProtection;
  /** Shown only for quiz assignments with handwritten paper answers. */
  writtenReturn?: PublishWrittenReturnConfig;
}

export const PublishScoresModal: React.FC<PublishScoresModalProps> = ({
  assignmentTitle,
  currentVisibility,
  suggestedVisibility,
  onClose,
  onConfirm,
  showProtection = false,
  initialProtection,
  writtenReturn,
}) => {
  // Default the picker to whatever the assignment is currently set to (or
  // 'score-only' on first publish — the calmest non-empty choice).
  const initial: PublishScoresVisibility =
    currentVisibility && currentVisibility !== 'none'
      ? currentVisibility
      : suggestedVisibility && suggestedVisibility !== 'none'
        ? suggestedVisibility
        : 'score-only';
  const [selected, setSelected] = useState<PublishScoresVisibility>(initial);
  const [submitting, setSubmitting] = useState(false);
  const [confirmingUnpublish, setConfirmingUnpublish] = useState(false);
  const [protection, setProtection] = useState<ResultsProtection>(
    () => initialProtection ?? RESULTS_PROTECTION_DEFAULTS
  );
  const [writtenMode, setWrittenMode] = useState<WrittenReturnMode>(
    () => writtenReturn?.initialMode ?? DEFAULT_WRITTEN_RETURN_MODE
  );
  const [pendingTranscripts, setPendingTranscripts] = useState(0);
  const loadPendingCount = writtenReturn?.loadPendingCount;
  useEffect(() => {
    if (!loadPendingCount) return;
    let cancelled = false;
    loadPendingCount().then(
      (n) => {
        if (!cancelled) setPendingTranscripts(n);
      },
      () => undefined
    );
    return () => {
      cancelled = true;
    };
  }, [loadPendingCount]);

  const isPublished =
    currentVisibility !== undefined && currentVisibility !== 'none';

  const handleConfirm = async (visibility: PublishScoresVisibility) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      // Only forward protection when the caller wired the fieldset.
      if (showProtection) {
        if (writtenReturn) {
          await onConfirm(visibility, protection, writtenMode);
        } else {
          await onConfirm(visibility, protection);
        }
      } else if (writtenReturn) {
        await onConfirm(visibility, undefined, writtenMode);
      } else {
        await onConfirm(visibility);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={submitting ? () => undefined : onClose}
      ariaLabel="Publish scores to students"
      maxWidth="max-w-md"
      contentClassName=""
      customHeader={
        <div className="flex items-start justify-between gap-3 px-5 py-3.5 bg-brand-blue-primary text-white rounded-t-2xl">
          <div className="flex items-start gap-3">
            <div className="shrink-0 w-9 h-9 rounded-lg bg-white/15 text-white flex items-center justify-center">
              <Gauge className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Publish scores</h2>
              <p className="text-xs text-white/80 mt-0.5 truncate max-w-[20rem]">
                {assignmentTitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close"
            {...tourAttr('publish-scores.close')}
            className="shrink-0 rounded-lg p-1 text-white/80 hover:bg-white/15 hover:text-white transition-colors disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      }
    >
      <div className="px-5 pb-5 pt-4 space-y-3">
        <div
          role="radiogroup"
          aria-label="Score visibility"
          className="space-y-2"
          onKeyDown={(e) => {
            if (submitting) return;
            // Vertical layout: remap Down/Up onto the helper's Right/Left (local, not in radioGroupKeyNav.ts — that file has other pending edits).
            const key =
              e.key === 'ArrowDown'
                ? 'ArrowRight'
                : e.key === 'ArrowUp'
                  ? 'ArrowLeft'
                  : e.key;
            handleRadioGroupKeyDown(
              { ...e, key, preventDefault: () => e.preventDefault() },
              PUBLISH_LEVEL_OPTIONS,
              (opt) => setSelected(opt.id)
            );
          }}
        >
          {PUBLISH_LEVEL_OPTIONS.map((opt) => {
            const isActive = selected === opt.id;
            const Icon = opt.Icon;
            return (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={isActive}
                tabIndex={isActive ? 0 : -1}
                onClick={() => setSelected(opt.id)}
                disabled={submitting}
                {...tourAttr('publish-scores.level')}
                className={`w-full text-left rounded-xl border px-4 py-3 transition-all focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40 disabled:opacity-50 ${
                  isActive
                    ? 'border-brand-blue-primary bg-brand-blue-lighter/30 shadow-xs'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`shrink-0 w-9 h-9 rounded-lg flex items-center justify-center ${
                      isActive
                        ? 'bg-brand-blue-primary text-white'
                        : 'bg-slate-100 text-slate-500'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-bold text-slate-900 text-sm">
                      {opt.title}
                    </h3>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {writtenReturn && (
          <fieldset className="rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3 space-y-2">
            <SectionLabel
              as="legend"
              size="xs"
              tracking="wide"
              space="none"
              className="px-1"
            >
              Written answers
            </SectionLabel>
            <div
              role="radiogroup"
              aria-label="Written answers"
              className="grid grid-cols-3 gap-2"
              onKeyDown={(e) => {
                if (submitting) return;
                handleRadioGroupKeyDown(e, WRITTEN_RETURN_OPTIONS, (opt) =>
                  setWrittenMode(opt.id)
                );
              }}
            >
              {WRITTEN_RETURN_OPTIONS.map((opt) => {
                const isActive = writtenMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={isActive}
                    tabIndex={isActive ? 0 : -1}
                    onClick={() => setWrittenMode(opt.id)}
                    disabled={submitting}
                    {...tourAttr('publish-scores.written-mode')}
                    className={`rounded-lg border px-2 py-1.5 text-sm font-semibold transition-colors focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40 disabled:opacity-50 ${
                      isActive
                        ? 'border-brand-blue-primary bg-brand-blue-lighter/30 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    {opt.title}
                  </button>
                );
              })}
            </div>
            {pendingTranscripts > 0 && (
              <p
                role="status"
                className="flex items-start gap-1.5 text-xs text-amber-800"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" />
                {pendingTranscripts === 1
                  ? '1 answer still transcribing. It publishes as awaiting grade.'
                  : `${pendingTranscripts} answers still transcribing. They publish as awaiting grade.`}
              </p>
            )}
          </fieldset>
        )}

        {showProtection && (
          <ResultsProtectionFieldset
            value={protection}
            onChange={setProtection}
            disabled={submitting}
          />
        )}

        {confirmingUnpublish ? (
          <div className="pt-2 space-y-2" role="alert">
            <p className="text-sm text-slate-700">
              Students will no longer be able to see their scores or responses.
              You can republish anytime.
            </p>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setConfirmingUnpublish(false)}
                disabled={submitting}
                {...tourAttr('publish-scores.unpublish-cancel')}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirm('none')}
                disabled={submitting}
                {...tourAttr('publish-scores.unpublish-confirm')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-red-primary px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-brand-red-dark transition-colors disabled:opacity-60"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                Unpublish
              </button>
            </div>
          </div>
        ) : (
          <div className="pt-2 flex flex-col-reverse sm:flex-row gap-2 sm:justify-between">
            {isPublished ? (
              <button
                type="button"
                onClick={() => setConfirmingUnpublish(true)}
                disabled={submitting}
                {...tourAttr('publish-scores.unpublish')}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-50"
              >
                <EyeOff className="w-4 h-4" />
                Unpublish
              </button>
            ) : (
              <span />
            )}
            <div className="flex gap-2 sm:justify-end">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                {...tourAttr('publish-scores.cancel')}
                className="rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirm(selected)}
                disabled={submitting}
                {...tourAttr('publish-scores.confirm')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-blue-primary px-4 py-2 text-sm font-semibold text-white shadow-xs hover:bg-brand-blue-dark transition-colors disabled:opacity-60"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {isPublished ? 'Update' : 'Publish'}
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
