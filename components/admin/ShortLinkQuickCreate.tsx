import React from 'react';
import { tourAttr } from '@/config/tourAnchors';
import { Link2 } from 'lucide-react';

import { ShortLinkCreateForm } from './LinkShortenerManager';
import { Modal } from '@/components/common/Modal';
import { ModalHeader } from '@/components/common/ModalHeader';

interface ShortLinkQuickCreateProps {
  onClose: () => void;
}

export const ShortLinkQuickCreate: React.FC<ShortLinkQuickCreateProps> = ({
  onClose,
}) => {
  return (
    <Modal
      isOpen
      onClose={onClose}
      variant="bare"
      maxWidth="max-w-lg"
      captureEscape
      ariaLabelledby="short-link-quick-create-title"
      className="rounded-2xl bg-white shadow-xl"
    >
      <ModalHeader
        leading={
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/15">
            <Link2 className="h-5 w-5" />
          </div>
        }
        title="Shorten a URL"
        titleId="short-link-quick-create-title"
        onClose={onClose}
        closeAttrs={tourAttr('admin.links.modal-close')}
      />
      <div className="p-6">
        <ShortLinkCreateForm compact />
      </div>
    </Modal>
  );
};
