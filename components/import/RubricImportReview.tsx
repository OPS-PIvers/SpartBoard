// Review of an imported rubric (a Schoology send or an AI read) before it saves to the Rubric Library.
import React, { useState } from 'react';
import { AlertCircle } from 'lucide-react';
import type { Rubric } from '@/types';
import { tourAttr } from '@/config/tourAnchors';
import { RubricTableModal } from '@/components/widgets/QuizWidget/components/RubricTableModal';
import { useRubricLevelOrder } from '@/hooks/useRubricLevelOrder';
import { validateRubric } from '@/utils/rubricValidate';
import type { RubricDraft } from '@/utils/import/rubricFromSend';

interface RubricImportReviewProps {
  draft: RubricDraft;
  warnings: string[];
  onCancel: () => void;
  onSave: (rubric: Rubric) => Promise<void>;
  /** Renders as a page (the Library page) instead of a window. */
  asPage?: { backLabel: string };
}

export const RubricImportReview: React.FC<RubricImportReviewProps> = ({
  draft: initial,
  warnings,
  onCancel,
  onSave,
  asPage,
}) => {
  const [draft, setDraft] = useState<Rubric>(() => {
    const now = Date.now();
    return {
      ...initial,
      id: crypto.randomUUID(),
      createdAt: now,
      updatedAt: now,
    };
  });
  const [order, switchOrder] = useRubricLevelOrder();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const errors = validateRubric(draft);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave({ ...draft, title: draft.title.trim() });
    } catch (err) {
      console.error('[Import] rubric save failed', err);
      setError('Couldn’t save this rubric. Try again.');
      setSaving(false);
    }
  };

  return (
    // Keeps Escape in the rubric review from also closing the board behind it.
    <div
      onKeyDown={(e) => e.stopPropagation()}
      {...(asPage
        ? {
            className: 'fixed inset-0 z-modal flex flex-col bg-white',
            role: 'dialog',
            'aria-modal': true,
            'aria-label': draft.title || 'Imported rubric',
          }
        : {})}
    >
      <RubricTableModal
        rubric={draft}
        order={order}
        onOrderChange={switchOrder}
        scores={new Map()}
        onClose={onCancel}
        editStructure
        {...(asPage ? { asPage } : {})}
        controlled={{
          draft,
          setDraft,
          toolbar:
            warnings.length > 0 ? (
              <ul className="mb-4 space-y-1">
                {warnings.map((w) => (
                  <li
                    key={w}
                    className="flex items-start gap-2 text-sm font-semibold text-amber-800"
                  >
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0"
                      aria-hidden
                    />
                    {w}
                  </li>
                ))}
              </ul>
            ) : undefined,
          footer: (
            <div className="flex flex-col items-center gap-2">
              {(error ?? errors[0]) && (
                <p
                  className="text-sm font-bold text-rose-700"
                  role={error ? 'alert' : undefined}
                >
                  {error ?? errors[0]}
                </p>
              )}
              <div className="flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={onCancel}
                  disabled={saving}
                  {...tourAttr('import-rubric.cancel')}
                  className="rounded-lg border border-slate-300 bg-white px-6 py-2.5 text-sm font-bold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void save()}
                  disabled={saving || errors.length > 0}
                  {...tourAttr('import-rubric.save')}
                  className="rounded-lg bg-brand-blue-primary px-8 py-2.5 text-sm font-bold text-white transition-colors hover:bg-brand-blue-dark disabled:opacity-50"
                >
                  Save to library
                </button>
              </div>
            </div>
          ),
        }}
      />
    </div>
  );
};
