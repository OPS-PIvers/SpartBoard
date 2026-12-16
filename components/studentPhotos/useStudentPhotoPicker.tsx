import { createContext, useRef, useState } from 'react';
import {
  ImagePicker,
  type ImagePickerHandle,
} from '@/components/common/imagePicker/ImagePicker';
import { useStudentPhotos } from './photoUtils';

export interface StudentPhotoTarget {
  /** photoKeyFor(student): the same photo follows the student into every class. */
  key: string;
  /** Saved as the Drive file's name. */
  name: string;
  /** Used in the confirmation, e.g. "Photo added for Kai." */
  first: string;
}

export type StudentPhotoNotify = (
  message: string,
  kind: 'success' | 'error'
) => void;

/** The one paste, upload and remove picker for student photos, shared by the Seating Chart and Edit Class. */
export const useStudentPhotoPicker = (options: {
  tourScope: { type: string; field: string };
  notify?: StudentPhotoNotify;
}) => {
  const { tourScope, notify } = options;
  const photos = useStudentPhotos();
  const pickerRef = useRef<ImagePickerHandle>(null);
  const [target, setTarget] = useState<StudentPhotoTarget | null>(null);

  const open = (next: StudentPhotoTarget, at: HTMLElement) => {
    setTarget(next);
    pickerRef.current?.openAt(at);
  };

  const take = async (files: File[]) => {
    if (!target || !files[0]) return false;
    try {
      await photos.save(target.key, files[0], target.name);
      notify?.(`Photo added for ${target.first}.`, 'success');
      return true;
    } catch (err) {
      notify?.(
        err instanceof Error && err.message.startsWith('Connect')
          ? err.message
          : 'The photo could not be saved. Try again.',
        'error'
      );
      return false;
    }
  };

  const remove =
    target && photos.urlFor(target.key)
      ? () => {
          void photos
            .remove(target.key)
            .catch(() =>
              notify?.('The photo could not be removed. Try again.', 'error')
            );
        }
      : undefined;

  const picker = (
    <ImagePicker
      layout="detached"
      handleRef={pickerRef}
      label="Student photo"
      takeFiles={take}
      onRemove={remove}
      tourScope={tourScope}
    />
  );

  return { picker, open, photos };
};

export type StudentPhotoPickerApi = ReturnType<typeof useStudentPhotoPicker>;

export const StudentPhotoPickerContext =
  createContext<StudentPhotoPickerApi | null>(null);
