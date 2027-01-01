import React from 'react';
import { type LucideIcon } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { ModalHeader } from '@/components/common/ModalHeader';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { PlcImportModeOptions } from './PlcImportModeOptions';

export const PlcImportModal: React.FC<{
  ariaLabel: string;
  Icon: LucideIcon;
  title: string;
  subtitle: string;
  closeLabel: string;
  prompt?: string;
  onPick: React.ComponentProps<typeof PlcImportModeOptions>['onPick'];
  onClose: () => void;
  closeAnchor: TourAnchorAttrs;
  canSync: boolean;
}> = ({
  ariaLabel,
  Icon,
  title,
  subtitle,
  closeLabel,
  prompt,
  onPick,
  onClose,
  closeAnchor,
  canSync,
}) => (
  <Modal
    isOpen
    onClose={onClose}
    ariaLabel={ariaLabel}
    maxWidth="max-w-md"
    contentClassName=""
    customHeader={
      <ModalHeader
        leading={
          <div className="shrink-0 w-9 h-9 rounded-lg bg-white/15 text-white flex items-center justify-center">
            <Icon className="w-5 h-5" />
          </div>
        }
        title={title}
        subtitle={<p className="truncate max-w-[20rem]">{subtitle}</p>}
        onClose={onClose}
        closeLabel={closeLabel}
        closeAttrs={closeAnchor}
      />
    }
  >
    <div className="px-5 pb-5 pt-4 space-y-3">
      {prompt && <p className="text-xs text-slate-600">{prompt}</p>}
      <PlcImportModeOptions onPick={onPick} canSync={canSync} />
    </div>
  </Modal>
);
