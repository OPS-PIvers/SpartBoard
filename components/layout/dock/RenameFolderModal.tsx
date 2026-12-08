import React, { useState } from 'react';
import { GlassCard } from '@/components/common/GlassCard';
import { Modal } from '@/components/common/Modal';
import { GlobalStyle } from '@/types';
import { tourAttr } from '@/config/tourAnchors';
import { isImeComposing } from '@/utils/imeComposing';
import { SectionLabel } from '@/components/common/SectionLabel';

interface RenameFolderModalProps {
  name: string;
  title?: string;
  onClose: () => void;
  onSave: (newName: string) => void;
  globalStyle?: GlobalStyle;
}

export const RenameFolderModal: React.FC<RenameFolderModalProps> = ({
  name,
  title = 'Rename Folder',
  onClose,
  onSave,
  globalStyle,
}) => {
  const [val, setVal] = useState(name);
  const [showError, setShowError] = useState(false);

  const commit = () => {
    const trimmed = val.trim();
    if (!trimmed) {
      setShowError(true);
      return;
    }
    onSave(trimmed);
  };

  return (
    <Modal isOpen={true} onClose={onClose} variant="bare" zIndex="z-critical">
      <GlassCard
        globalStyle={globalStyle}
        className="w-full max-w-sm p-6 shadow-2xl animate-in zoom-in-95 duration-200"
      >
        <SectionLabel as="h3" size="sm" weight="black" tone="ink" space="xl">
          {title}
        </SectionLabel>
        <input
          type="text"
          value={val}
          onChange={(e) => {
            setVal(e.target.value);
            if (showError) setShowError(false);
          }}
          autoFocus
          {...tourAttr('dock.rename-folder-input')}
          placeholder="Folder name..."
          aria-invalid={showError || undefined}
          aria-describedby={showError ? 'rename-folder-error' : undefined}
          className={`w-full px-4 py-3 bg-slate-100 border-none rounded-xl focus:ring-2 text-sm font-bold ${showError ? 'ring-2 ring-brand-red-primary focus:ring-brand-red-primary' : 'focus:ring-brand-blue-primary'}`}
          onKeyDown={(e) => e.key === 'Enter' && !isImeComposing(e) && commit()}
        />
        {showError && (
          <p
            id="rename-folder-error"
            role="alert"
            className="text-xxs text-brand-red-primary mt-1 mb-4"
          >
            Folder name can&apos;t be empty.
          </p>
        )}
        <div className={showError ? 'flex gap-3' : 'flex gap-3 mt-6'}>
          <button
            onClick={onClose}
            {...tourAttr('dock.rename-folder-cancel')}
            className="flex-1 py-3 text-xs font-black uppercase tracking-widest text-slate-500 bg-slate-100 rounded-xl hover:bg-slate-200 transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={commit}
            {...tourAttr('dock.rename-folder-save')}
            className="flex-1 py-3 text-xs font-black uppercase tracking-widest text-white bg-brand-blue-primary rounded-xl hover:bg-brand-blue-dark shadow-lg shadow-brand-blue-primary/20 transition-all"
          >
            Save
          </button>
        </div>
      </GlassCard>
    </Modal>
  );
};
