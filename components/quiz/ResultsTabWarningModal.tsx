import { Button } from '@/components/common/Button';
import React from 'react';
import { Modal } from '@/components/common/Modal';
import { tourAttr } from '@/config/tourAnchors';

interface ResultsTabWarningModalProps {
  open: boolean;
  warningCount: number;
  threshold: number;
  onDismiss: () => void;
}

export const ResultsTabWarningModal: React.FC<ResultsTabWarningModalProps> = ({
  open,
  warningCount,
  threshold,
  onDismiss,
}) => {
  const titleId = React.useId();
  if (!open) return null;
  const remaining = Math.max(0, threshold - warningCount);
  return (
    <Modal
      isOpen
      onClose={onDismiss}
      dismissible={false}
      variant="bare"
      ariaLabelledby={titleId}
      className="rounded-xl border border-white/20 bg-slate-900 shadow-2xl"
    >
      <div className="p-6">
        <h2 id={titleId} className="text-lg font-semibold text-white">
          Stay on this tab
        </h2>
        <p className="mt-3 text-sm text-white/80">
          You left the results page. Your teacher is tracking this.
        </p>
        <p className="mt-2 text-sm font-medium text-amber-300">
          Warning {warningCount} of {threshold}
          {remaining > 0
            ? ` — ${remaining} more will lock you out.`
            : ' — next time you leave, you will be locked out.'}
        </p>
        <Button
          {...tourAttr('student.quiz.results-tab-warning-dismiss')}
          type="button"
          autoFocus
          onClick={onDismiss}
          textCase="sentence"
          fullWidth
          className="mt-5"
        >
          I understand
        </Button>
      </div>
    </Modal>
  );
};
