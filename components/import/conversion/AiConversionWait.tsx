import { Button } from '@/components/common/Button';
import React from 'react';

import { Modal } from '@/components/common/Modal';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { Spinner } from '@/components/common/Spinner';

/** The window shown while an AI Conversion runs, with its one Cancel. */
export const AiConversionWait: React.FC<{
  title: string;
  status: string;
  note?: string;
  onCancel: () => void;
  cancelAnchor: TourAnchorAttrs;
  /** Raise it over another open modal, as the rubric review does. */
  zIndex?: string;
}> = ({ title, status, note, onCancel, cancelAnchor, zIndex }) => (
  <Modal
    isOpen
    {...(zIndex ? { zIndex } : {})}
    onClose={onCancel}
    title={title}
    maxWidth="max-w-sm"
    footer={
      <div className="flex justify-center px-6 py-3">
        {/* no-tour-anchor: each caller passes its own Cancel anchor */}
        <Button
          type="button"
          onClick={onCancel}
          {...cancelAnchor}
          variant="quiet"
          textCase="sentence"
          shape="xl"
        >
          Cancel
        </Button>
      </div>
    }
  >
    <div className="py-6 text-center">
      <p
        role="status"
        className="flex items-center justify-center gap-2 text-sm font-medium text-slate-600"
      >
        <Spinner size="sm" />
        {status}
      </p>
      {note && <p className="pt-2 text-xs text-slate-500">{note}</p>}
    </div>
  </Modal>
);
