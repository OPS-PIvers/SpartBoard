import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { useTranslation } from 'react-i18next';
import { X, Trash2, Image as ImageIcon, Save } from 'lucide-react';
import { useStorage } from '@/hooks/useStorage';
import { useImageUpload } from '@/hooks/useImageUpload';
import { Card } from '@/components/common/Card';
import { SettingsLabel } from '@/components/common/SettingsLabel';
import { GlobalSticker, GradeLevel } from '@/types';
import { ALL_GRADE_LEVELS } from '@/config/widgetGradeLevels';
import { useDialog } from '@/context/useDialog';
import { Modal } from '@/components/common/Modal';
import { ImagePicker } from '@/components/common/imagePicker/ImagePicker';
import { SectionLabel } from '@/components/common/SectionLabel';

interface StickerLibraryModalProps {
  stickers: (string | GlobalSticker)[];
  onClose: () => void;
  onDiscard: (originalStickers: (string | GlobalSticker)[]) => void;
  onStickersChange: (stickers: (string | GlobalSticker)[]) => void;
  onSave: () => Promise<void>;
  isSaving: boolean;
  hasUnsavedChanges: boolean;
}

export const StickerLibraryModal: React.FC<StickerLibraryModalProps> = ({
  stickers,
  onClose,
  onDiscard,
  onStickersChange,
  onSave,
  isSaving,
  hasUnsavedChanges,
}) => {
  const { t } = useTranslation();
  const { uploadAdminSticker, deleteAdminAsset } = useStorage();
  const { processAndUploadImage } = useImageUpload({
    uploadFn: uploadAdminSticker,
  });
  const { showConfirm } = useDialog();
  // Several picked images arrive one after another, before the parent re-renders.
  const latestStickersRef = useRef(stickers);
  useLayoutEffect(() => {
    latestStickersRef.current = stickers;
  });

  // Normalize stickers to GlobalSticker objects
  const normalizedStickers = React.useMemo(() => {
    return stickers.map((s) => {
      if (typeof s === 'string') {
        return { url: s, gradeLevels: [...ALL_GRADE_LEVELS] };
      }
      return {
        ...s,
        gradeLevels: s.gradeLevels ?? [...ALL_GRADE_LEVELS],
      };
    });
  }, [stickers]);

  // Tracks URLs uploaded during this modal session that have not yet been
  // persisted to Firestore. Used to clean up orphaned Storage objects when
  // the user removes a freshly-uploaded sticker or discards the modal.
  const uploadedThisSessionRef = useRef<Set<string>>(new Set());
  // Snapshot of stickers as they were when the modal first opened (or after
  // a successful save), used to revert parent state on discard.
  const initialStickersRef = useRef<(string | GlobalSticker)[]>(stickers);

  // When a save completes successfully (isSaving: true → false and no longer
  // dirty), advance the baseline so a subsequent cancel can't delete already-
  // saved stickers.
  const prevIsSavingRef = useRef(isSaving);
  useEffect(() => {
    const wasSaving = prevIsSavingRef.current;
    prevIsSavingRef.current = isSaving;
    if (wasSaving && !isSaving && !hasUnsavedChanges) {
      // Save succeeded — update baseline
      initialStickersRef.current = stickers;
      uploadedThisSessionRef.current.clear();
    }
  }, [isSaving, hasUnsavedChanges, stickers]);

  const addPickedSticker = (url: string) => {
    const next = [
      ...latestStickersRef.current,
      { url, gradeLevels: [...ALL_GRADE_LEVELS] },
    ];
    latestStickersRef.current = next;
    onStickersChange(next);
  };

  const removeSticker = (url: string) => {
    // If this sticker was uploaded in the current session it isn't in Firestore
    // yet, so it's safe to delete the Storage object immediately.
    if (uploadedThisSessionRef.current.has(url)) {
      uploadedThisSessionRef.current.delete(url);
      deleteAdminAsset(url).catch((err: unknown) =>
        console.warn('[StickerLibrary] Failed to delete image', err)
      );
    }
    onStickersChange(
      stickers.filter((s) =>
        typeof s === 'string' ? s !== url : s.url !== url
      )
    );
  };

  const toggleGradeLevel = (stickerUrl: string, level: GradeLevel) => {
    const nextStickers = normalizedStickers.map((s) => {
      if (s.url === stickerUrl) {
        const currentLevels = s.gradeLevels ?? [];
        const nextLevels = currentLevels.includes(level)
          ? currentLevels.filter((l) => l !== level)
          : [...currentLevels, level];
        return { ...s, gradeLevels: nextLevels };
      }
      return s;
    });
    onStickersChange(nextStickers);
  };

  const handleClose = async () => {
    if (hasUnsavedChanges) {
      const confirmed = await showConfirm(
        t('admin.stickers.confirmDiscardChanges'),
        {
          title: 'Discard Changes',
          variant: 'warning',
          confirmLabel: 'Discard',
        }
      );
      if (!confirmed) {
        return;
      }
      // Delete Storage objects for stickers uploaded this session that were
      // never saved to Firestore (i.e. still in the current list but not in
      // the original baseline).
      for (const url of uploadedThisSessionRef.current) {
        deleteAdminAsset(url).catch((err: unknown) =>
          console.warn('[StickerLibrary] Failed to delete image', err)
        );
      }
      uploadedThisSessionRef.current.clear();
      // Revert the parent's permission state to the pre-edit baseline so the
      // sticker card doesn't show phantom unsaved changes after close.
      onDiscard(initialStickersRef.current);
    }
    onClose();
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      variant="bare"
      zIndex="z-modal-nested"
      maxWidth="max-w-3xl"
      dismissible={false}
      className="h-[85vh] overflow-hidden rounded-2xl bg-white shadow-2xl [&>div]:flex [&>div]:flex-col [&>div]:overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-slate-200">
        <SectionLabel as="h3" size="sm" weight="black" space="none">
          {t('admin.stickers.title')}
        </SectionLabel>
        <div className="flex items-center gap-2">
          <button
            {...tourAttr('admin.stickers.save')}
            onClick={() => void onSave()}
            disabled={isSaving || !hasUnsavedChanges}
            className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
              hasUnsavedChanges
                ? 'bg-orange-500 hover:bg-orange-600 text-white shadow-xs'
                : 'bg-brand-blue-primary hover:bg-brand-blue-dark text-white'
            }`}
          >
            <Save className="w-3.5 h-3.5" />
            {isSaving
              ? t('common.saving')
              : hasUnsavedChanges
                ? t('admin.stickers.saveChanges')
                : t('common.saved')}
          </button>
          <button
            {...tourAttr('admin.stickers.modal-close')}
            onClick={handleClose}
            className="p-2 hover:bg-slate-100 rounded-full text-slate-400 transition-colors"
          >
            <X size={20} />
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-6 bg-slate-50 custom-scrollbar">
        <p className="text-sm text-slate-500 font-medium mb-4">
          {t('admin.stickers.description')}
        </p>

        <div className="mb-6">
          <ImagePicker
            multiple
            tourScope={{ type: 'admin.stickers', field: 'stickers' }}
            tourOverrides={{ upload: tourAttr('admin.stickers.upload') }}
            upload={async (file) => {
              const url = await processAndUploadImage(file);
              if (!url) throw new Error('Sticker upload failed.');
              uploadedThisSessionRef.current.add(url);
              return url;
            }}
            onChange={addPickedSticker}
          />
        </div>

        {/* Upload zone */}

        {/* Sticker grid */}
        {normalizedStickers.length === 0 ? (
          <div className="py-12 flex flex-col items-center justify-center bg-white border-2 border-dashed border-slate-200 rounded-3xl text-slate-400">
            <ImageIcon className="w-12 h-12 mb-4 opacity-20" />
            <SectionLabel
              as="p"
              size="xs"
              weight="black"
              tone="inherit"
              space="none"
            >
              No global stickers yet
            </SectionLabel>
            <p className="text-xs mt-1">
              Upload stickers above to make them available to all users.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {normalizedStickers.map((sticker, index) => (
              <Card
                key={sticker.url}
                padding="sm"
                hoverable
                className="flex flex-col gap-3 group"
              >
                <div className="relative aspect-square bg-slate-50 rounded-xl flex items-center justify-center overflow-hidden">
                  <img
                    src={sticker.url}
                    alt="Global sticker"
                    className="w-full h-full object-contain p-4"
                  />
                  <button
                    {...tourFieldAttr(
                      'admin.stickers.remove',
                      'admin',
                      String(index)
                    )}
                    onClick={() => removeSticker(sticker.url)}
                    className="absolute top-2 right-2 bg-red-500 text-white rounded-full opacity-0 group-hover:opacity-100 transition-all shadow-lg hover:bg-red-600 p-1.5 z-10"
                    title="Remove from global library"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-2">
                  <SettingsLabel
                    as="span"
                    id={`sticker-grade-levels-${index}`}
                    className="px-1"
                  >
                    Grade Levels
                  </SettingsLabel>
                  <div
                    role="group"
                    aria-labelledby={`sticker-grade-levels-${index}`}
                    className="grid grid-cols-2 gap-1.5"
                  >
                    {ALL_GRADE_LEVELS.map((level) => {
                      const isSelected = sticker.gradeLevels?.includes(level);
                      return (
                        <button
                          {...tourFieldAttr(
                            'admin.stickers.grade-level',
                            'admin',
                            level
                          )}
                          key={level}
                          onClick={() => toggleGradeLevel(sticker.url, level)}
                          className={`px-2 py-1.5 rounded-lg text-xxs font-black uppercase transition-all border-2 ${
                            isSelected
                              ? 'bg-brand-blue-primary text-white border-brand-blue-primary shadow-xs'
                              : 'bg-white text-slate-400 border-slate-100 hover:border-slate-200 hover:text-slate-500'
                          }`}
                        >
                          {level}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
};
