import React, { useState } from 'react';
import { Eye, Loader2, X } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import {
  tourAttr,
  tourFieldAttr,
  tourTypeAttr,
  type TourAnchorAttrs,
} from '@/config/tourAnchors';
import { PUBLISH_LEVEL_OPTIONS } from '@/components/common/library/publishScoreLevels';
import {
  RESULTS_PROTECTION_DEFAULTS,
  type QuizScoreVisibility,
  type ResultsProtection,
} from '@/types';
import { ResultsProtectionFieldset } from '@/components/common/library/ResultsProtectionFieldset';
import { useAuth } from '@/context/useAuth';
import {
  resultsExpiryFromPreset,
  type ResultsExpiryPreset,
} from '@/utils/quizResultsVisibility';
import { SectionLabel } from '@/components/common/SectionLabel';

type ShownVisibility = Exclude<QuizScoreVisibility, 'none'>;

const EXPIRY_OPTIONS: { id: ResultsExpiryPreset; label: string }[] = [
  { id: 'none', label: 'No end date' },
  { id: 'today', label: 'End of today' },
  { id: '3days', label: '3 days' },
  { id: '1week', label: '1 week' },
];

/** Live-tour anchors for another widget's copy of this dialog; Quiz's are the default. */
export interface ShowResultsDialogAnchors {
  level: (level: string) => TourAnchorAttrs;
  expiry: (preset: string) => TourAnchorAttrs;
  cancel: TourAnchorAttrs;
  confirm: TourAnchorAttrs;
}

interface ShowResultsDialogProps {
  /** One name, or "3 students", for the heading. */
  targetLabel: string;
  initialVisibility?: QuizScoreVisibility;
  initialProtection?: ResultsProtection;
  onClose: () => void;
  onConfirm: (
    visibility: ShownVisibility,
    expiresAt: number | null,
    protection: ResultsProtection | undefined
  ) => Promise<void>;
  anchors?: ShowResultsDialogAnchors;
}

export const ShowResultsDialog: React.FC<ShowResultsDialogProps> = ({
  targetLabel,
  initialVisibility,
  initialProtection,
  onClose,
  onConfirm,
  anchors,
}) => {
  const { canAccessFeature } = useAuth();
  const showProtection = canAccessFeature('gradebook');
  const [protection, setProtection] = useState<ResultsProtection>(
    () => initialProtection ?? RESULTS_PROTECTION_DEFAULTS
  );
  const [visibility, setVisibility] = useState<ShownVisibility>(
    initialVisibility && initialVisibility !== 'none'
      ? initialVisibility
      : 'score-only'
  );
  const [expiry, setExpiry] = useState<ResultsExpiryPreset>('none');
  const [submitting, setSubmitting] = useState(false);

  const handleConfirm = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await onConfirm(
        visibility,
        resultsExpiryFromPreset(expiry),
        showProtection ? protection : undefined
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen
      onClose={submitting ? () => undefined : onClose}
      ariaLabel={`Show results to ${targetLabel}`}
      maxWidth="max-w-md"
      contentClassName=""
      customHeader={
        <div className="flex items-start justify-between gap-3 px-5 py-3.5 bg-brand-blue-primary text-white rounded-t-2xl">
          <div className="flex items-start gap-3 min-w-0">
            <div className="shrink-0 w-9 h-9 rounded-lg bg-white/15 text-white flex items-center justify-center">
              <Eye className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white truncate">
                Show results to {targetLabel}
              </h2>
              <p className="text-xs text-white/80 mt-0.5">
                The rest of the class keeps its current setting.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close"
            {...tourAttr('modal.close')}
            className="shrink-0 rounded-lg p-1 text-white/80 hover:bg-white/15 hover:text-white transition-colors disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      }
    >
      <div className="px-5 pb-5 pt-4 space-y-4">
        <fieldset className="space-y-2">
          <SectionLabel as="legend" size="xs" tracking="wide" space="xs">
            What they see
          </SectionLabel>
          {PUBLISH_LEVEL_OPTIONS.map((opt) => {
            const id = opt.id as ShownVisibility;
            const active = visibility === id;
            return (
              <label
                key={id}
                className={`flex items-start gap-3 rounded-xl border px-4 py-3 cursor-pointer transition-colors ${
                  active
                    ? 'border-brand-blue-primary bg-brand-blue-lighter/30'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <input
                  type="radio"
                  name="student-results-level"
                  {...(anchors?.level(id) ??
                    tourFieldAttr(
                      'quiz-results.show-results-level',
                      'quiz',
                      id
                    ))}
                  value={id}
                  checked={active}
                  onChange={() => setVisibility(id)}
                  disabled={submitting}
                  className="mt-0.5 h-4 w-4 text-brand-blue-primary focus:ring-brand-blue-primary/40"
                />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-bold text-slate-900">
                    {opt.title}
                  </span>
                </span>
              </label>
            );
          })}
        </fieldset>

        <fieldset>
          <SectionLabel as="legend" size="xs" tracking="wide" space="md">
            Stop showing
          </SectionLabel>
          <div className="flex flex-wrap gap-2">
            {EXPIRY_OPTIONS.map((opt) => (
              <label
                key={opt.id}
                className={`rounded-lg border px-3 py-1.5 text-sm font-semibold cursor-pointer transition-colors has-focus-visible:ring-2 has-focus-visible:ring-brand-blue-primary/40 ${
                  expiry === opt.id
                    ? 'border-brand-blue-primary bg-brand-blue-primary text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                }`}
              >
                <input
                  type="radio"
                  name="student-results-expiry"
                  {...(anchors?.expiry(opt.id) ??
                    tourFieldAttr(
                      'quiz-results.show-results-expiry',
                      'quiz',
                      opt.id
                    ))}
                  value={opt.id}
                  checked={expiry === opt.id}
                  onChange={() => setExpiry(opt.id)}
                  disabled={submitting}
                  className="sr-only"
                />
                {opt.label}
              </label>
            ))}
          </div>
        </fieldset>

        {showProtection && (
          <ResultsProtectionFieldset
            value={protection}
            onChange={setProtection}
            disabled={submitting}
          />
        )}

        <p className="text-xs text-slate-500">
          Grades are not sent to Google Classroom or Schoology.
        </p>

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            {...(anchors?.cancel ??
              tourTypeAttr('quiz-results.show-results-cancel', 'quiz'))}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleConfirm()}
            disabled={submitting}
            {...(anchors?.confirm ??
              tourTypeAttr('quiz-results.show-results-confirm', 'quiz'))}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-blue-primary px-4 py-2 text-sm font-semibold text-white hover:bg-brand-blue-light disabled:opacity-60"
          >
            {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
            Show results
          </button>
        </div>
      </div>
    </Modal>
  );
};
