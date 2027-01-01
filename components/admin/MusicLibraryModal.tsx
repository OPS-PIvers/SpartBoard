import React from 'react';
import { tourAttr } from '@/config/tourAnchors';
import { Music, X } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { ModalHeader } from '@/components/common/ModalHeader';
import { MusicManager } from './MusicManager';
import { IconButton } from '@/components/common/IconButton';

interface MusicLibraryModalProps {
  onClose: () => void;
}

export const MusicLibraryModal: React.FC<MusicLibraryModalProps> = ({
  onClose,
}) => {
  const header = (
    <ModalHeader
      leading={
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/15">
          <Music className="h-5 w-5" />
        </div>
      }
      title="Music Library"
      subtitle="Classroom Radio Stations"
      actions={
        <IconButton
          icon={<X size={20} />}
          label="Close music library"
          variant="on-dark"
          size="sm"
          {...tourAttr('admin.music.modal-close')}
          onClick={onClose}
        />
      }
    />
  );

  const footer = (
    <div className="flex items-center justify-end w-full">
      <button
        {...tourAttr('admin.music.modal-done')}
        type="button"
        onClick={onClose}
        className="px-6 py-2.5 rounded-2xl text-sm font-black text-slate-500 hover:bg-white transition-all border border-transparent hover:border-slate-200"
      >
        Close
      </button>
    </div>
  );

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      maxWidth="max-w-2xl"
      zIndex="z-modal-nested"
      customHeader={header}
      footer={footer}
      className="p-0!"
      contentClassName=""
      footerClassName="px-6 py-4 flex items-center justify-end w-full"
    >
      <div className="p-6">
        <MusicManager />
      </div>
    </Modal>
  );
};
