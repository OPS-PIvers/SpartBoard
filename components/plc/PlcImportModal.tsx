import React from 'react';
import { X, type LucideIcon } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { IconButton } from '@/components/common/IconButton';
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
      <div className="flex items-start justify-between gap-3 px-5 py-3.5 bg-brand-blue-primary text-white rounded-t-2xl">
        <div className="flex items-start gap-3">
          <div className="shrink-0 w-9 h-9 rounded-lg bg-white/15 text-white flex items-center justify-center">
            <Icon className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">{title}</h2>
            <p className="text-xs text-white/80 mt-0.5 truncate max-w-[20rem]">
              {subtitle}
            </p>
          </div>
        </div>
        <IconButton
          icon={<X className="w-5 h-5" />}
          label={closeLabel}
          variant="on-dark"
          size="xs"
          shape="square"
          className="shrink-0"
          {...closeAnchor}
          onClick={onClose}
        />
      </div>
    }
  >
    <div className="px-5 pb-5 pt-4 space-y-3">
      {prompt && <p className="text-xs text-slate-600">{prompt}</p>}
      <PlcImportModeOptions onPick={onPick} canSync={canSync} />
    </div>
  </Modal>
);
