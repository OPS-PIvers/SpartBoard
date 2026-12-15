import { createContext, useContext } from 'react';
import type { Student } from '@/types';

export const STUDENT_PHOTO_FOLDER = 'Assets/StudentPhotos';
export const PHOTO_PROP = 'spartboardStudentPhoto';
/** Longest side a saved photo keeps; seats and print never need more. */
const PHOTO_MAX_PX = 480;

/** One photo per student across every class: ClassLink id first, so it survives roster rebuilds. */
export const photoKeyFor = (
  s: Pick<Student, 'id' | 'classLinkSourcedId'>
): string => s.classLinkSourcedId ?? s.id;

export type PhotoStatus = 'off' | 'loading' | 'ready' | 'error';

export interface StudentPhotosApi {
  status: PhotoStatus;
  /** A displayable URL for the student's photo, once loaded. */
  urlFor: (key: string) => string | undefined;
  save: (key: string, image: Blob, nameHint: string) => Promise<void>;
  remove: (key: string) => Promise<void>;
  /** A data URL of the photo for printing, or undefined. */
  dataUrlFor: (key: string) => Promise<string | undefined>;
}

export const NO_PHOTOS: StudentPhotosApi = {
  status: 'off',
  urlFor: () => undefined,
  save: () => Promise.reject(new Error('Connect Google Drive to add photos.')),
  remove: () => Promise.resolve(),
  dataUrlFor: () => Promise.resolve(undefined),
};

export const StudentPhotosContext = createContext<StudentPhotosApi | null>(
  null
);

export const useStudentPhotos = (): StudentPhotosApi =>
  useContext(StudentPhotosContext) ?? NO_PHOTOS;

/** Shrinks a pasted picture to a small JPEG so seats load fast. */
export async function shrinkPhoto(image: Blob): Promise<Blob> {
  if (typeof createImageBitmap !== 'function') return image;
  const bitmap = await createImageBitmap(image);
  const scale = Math.min(
    1,
    PHOTO_MAX_PX / Math.max(bitmap.width, bitmap.height)
  );
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return image;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/jpeg', 0.86)
  );
  return blob ?? image;
}

export const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsDataURL(blob);
  });

/** The first image on a clipboard or drop, if any. */
export const imageFromTransfer = (data: DataTransfer | null): File | null => {
  if (!data) return null;
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const f = item.getAsFile();
      if (f) return f;
    }
  }
  for (const f of Array.from(data.files ?? []))
    if (f.type.startsWith('image/')) return f;
  return null;
};
