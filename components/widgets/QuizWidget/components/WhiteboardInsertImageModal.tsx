import React, { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';
import type { WhiteboardPlacedImage, WhiteboardStartingImage } from '@/types';
import { Modal } from '@/components/common/Modal';
import { tourTypeAttr } from '@/config/tourAnchors';
import { WHITEBOARD_STARTING_IMAGES_MAX } from '@/config/quizRecordingDefaults';
import { startingImageSrc } from '@/utils/whiteboard/startingPage';
import { defaultImagePlacement } from './whiteboardStartingPageEdit';
import { MAX_IMAGE_BYTES } from './useWhiteboardImageUpload';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { ImagePicker } from '@/components/common/imagePicker/ImagePicker';

export interface WhiteboardInsertImageModalProps {
  images: WhiteboardPlacedImage[];
  /** Uploads through the quiz-stimulus Drive path; null when cancelled. */
  onUploadImage: (file: File) => Promise<WhiteboardStartingImage | null>;
  onChange: (images: WhiteboardPlacedImage[]) => void;
  onClose: () => void;
}

/** Adds starting page images through the shared image picker, and removes them. */
export const WhiteboardInsertImageModal: React.FC<
  WhiteboardInsertImageModalProps
> = ({ images, onUploadImage, onChange, onClose }) => {
  const { t } = useTranslation();
  const tk = (key: string, opts?: Record<string, unknown>) =>
    t(`quizMediaResponse.authoring.whiteboard.${key}`, opts);
  const full = images.length >= WHITEBOARD_STARTING_IMAGES_MAX;
  // The picker hands back a key; the uploaded image waits here until it is placed.
  const placedRef = useRef(images);
  const pendingRef = useRef(new Map<string, WhiteboardStartingImage>());
  useLayoutEffect(() => {
    placedRef.current = images;
  });
  const uploadOne = async (file: File): Promise<string | null> => {
    if (placedRef.current.length >= WHITEBOARD_STARTING_IMAGES_MAX) return null;
    const uploaded = await onUploadImage(file);
    if (!uploaded) return null;
    const key = crypto.randomUUID();
    pendingRef.current.set(key, uploaded);
    return key;
  };
  const placeOne = (key: string) => {
    const uploaded = pendingRef.current.get(key);
    pendingRef.current.delete(key);
    const current = placedRef.current;
    if (!uploaded || current.length >= WHITEBOARD_STARTING_IMAGES_MAX) return;
    const next = [...current, defaultImagePlacement(uploaded, current.length)];
    placedRef.current = next;
    onChange(next);
  };

  return (
    <Modal
      accent={LIBRARY_HEADER_ACCENTS.quiz}
      isOpen
      onClose={onClose}
      title={tk('insertImage')}
      maxWidth="max-w-lg"
      zIndex="z-modal-deep"
    >
      <div className="space-y-3">
        {full && (
          <p className="text-center text-sm text-slate-600">
            {tk('imageLimit', { max: WHITEBOARD_STARTING_IMAGES_MAX })}
          </p>
        )}
        {!full && (
          <ImagePicker
            upload={uploadOne}
            onChange={placeOne}
            multiple
            maxBytes={MAX_IMAGE_BYTES}
            tourScope={{ type: 'quiz', field: 'whiteboard-image' }}
            tourOverrides={{
              upload: tourTypeAttr(
                'quiz-editor.whiteboard-image-choose',
                'quiz'
              ),
            }}
          />
        )}

        {images.length > 0 && (
          <ul className="flex flex-wrap gap-3">
            {images.map((image, i) => (
              <li key={`${image.driveFileId}-${i}`} className="relative">
                <img
                  src={startingImageSrc(image)}
                  alt=""
                  className="h-12 w-16 rounded-sm border border-slate-200 bg-white object-contain"
                />
                <button
                  type="button"
                  onClick={() => onChange(images.filter((_, j) => j !== i))}
                  aria-label={tk('removeImageNumber', { n: i + 1 })}
                  title={tk('removeImageNumber', { n: i + 1 })}
                  className="touch-target-expand absolute -right-2 -top-2 flex h-5 w-5 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-600 shadow-xs hover:text-slate-900"
                  {...tourTypeAttr(
                    'quiz-editor.whiteboard-image-remove',
                    'quiz'
                  )}
                >
                  <X className="h-3 w-3" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
};
