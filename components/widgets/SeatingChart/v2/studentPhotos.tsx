import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { Student } from '@/types';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import { uploadDriveAsset } from '@/utils/driveAssetUpload';

export const STUDENT_PHOTO_FOLDER = 'Assets/StudentPhotos';
const PHOTO_PROP = 'spartboardStudentPhoto';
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

const NO_PHOTOS: StudentPhotosApi = {
  status: 'off',
  urlFor: () => undefined,
  save: () => Promise.reject(new Error('Connect Google Drive to add photos.')),
  remove: () => Promise.resolve(),
  dataUrlFor: () => Promise.resolve(undefined),
};

const StudentPhotosContext = createContext<StudentPhotosApi | null>(null);

export const useStudentPhotos = (): StudentPhotosApi =>
  useContext(StudentPhotosContext) ?? NO_PHOTOS;

/** Shrinks a pasted picture to a small JPEG so seats load fast. */
export async function shrinkPhoto(image: Blob): Promise<Blob> {
  if (typeof createImageBitmap !== 'function') return image;
  const bitmap = await createImageBitmap(image);
  const scale = Math.min(1, PHOTO_MAX_PX / Math.max(bitmap.width, bitmap.height));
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

const blobToDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsDataURL(blob);
  });

/** The first image on a clipboard or drop, if any. */
export const imageFromTransfer = (
  data: DataTransfer | null
): File | null => {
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

interface PhotoEntry {
  fileId: string;
  blob?: Blob;
  url?: string;
}

// Blob URLs live for the page so switching boards doesn't download again.
const loaded = new Map<string, { blob: Blob; url: string }>();

/** Loads and saves the teacher's student photos, kept private in their Drive. */
export const DriveStudentPhotosProvider: React.FC<{
  enabled: boolean;
  children: React.ReactNode;
}> = ({ enabled, children }) => {
  const { driveService } = useGoogleDrive();
  const [entries, setEntries] = useState<Map<string, PhotoEntry> | null>(null);
  const [status, setStatus] = useState<PhotoStatus>('off');

  useEffect(() => {
    if (!enabled || !driveService) return;
    let cancelled = false;
    void (async () => {
      setStatus('loading');
      try {
        const files = await driveService.listAppFolderFiles(STUDENT_PHOTO_FOLDER);
        const next = new Map<string, PhotoEntry>();
        // Newest first, so a stale duplicate never wins.
        for (const f of files) {
          const key = f.appProperties?.[PHOTO_PROP];
          if (key && !next.has(key)) next.set(key, { fileId: f.id });
        }
        await Promise.all(
          [...next.values()].map(async (entry) => {
            const hit = loaded.get(entry.fileId);
            if (hit) {
              entry.blob = hit.blob;
              entry.url = hit.url;
              return;
            }
            try {
              const blob = await driveService.downloadFile(entry.fileId);
              if (!blob.type.startsWith('image/')) return;
              const url = URL.createObjectURL(blob);
              loaded.set(entry.fileId, { blob, url });
              entry.blob = blob;
              entry.url = url;
            } catch {
              // One missing photo shouldn't hide the rest.
            }
          })
        );
        if (cancelled) return;
        setEntries(next);
        setStatus('ready');
      } catch (err) {
        console.warn('[SeatingChart] Student photos failed to load', err);
        if (!cancelled) setStatus('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled, driveService]);

  const save = useCallback(
    async (key: string, image: Blob, nameHint: string) => {
      if (!driveService) throw new Error('Connect Google Drive to add photos.');
      const small = await shrinkPhoto(image);
      const old = entries?.get(key);
      const file = await uploadDriveAsset(driveService, {
        blob: small,
        name: `${nameHint || 'Student'} photo.jpg`,
        folder: STUDENT_PHOTO_FOLDER,
        appProperties: { [PHOTO_PROP]: key },
        audience: 'private',
      });
      const url = URL.createObjectURL(small);
      loaded.set(file.id, { blob: small, url });
      setEntries((prev) => {
        const next = new Map(prev ?? []);
        next.set(key, { fileId: file.id, blob: small, url });
        return next;
      });
      setStatus('ready');
      if (old) await driveService.deleteFile(old.fileId).catch(() => undefined);
    },
    [driveService, entries]
  );

  const remove = useCallback(
    async (key: string) => {
      const old = entries?.get(key);
      if (!old || !driveService) return;
      await driveService.deleteFile(old.fileId);
      setEntries((prev) => {
        const next = new Map(prev ?? []);
        next.delete(key);
        return next;
      });
    },
    [driveService, entries]
  );

  const api = useMemo<StudentPhotosApi>(
    () =>
      !enabled || !driveService
        ? NO_PHOTOS
        : {
            status,
            urlFor: (key) => entries?.get(key)?.url,
            save,
            remove,
            dataUrlFor: async (key) => {
              const blob = entries?.get(key)?.blob;
              return blob ? blobToDataUrl(blob) : undefined;
            },
          },
    [enabled, driveService, status, entries, save, remove]
  );

  return (
    <StudentPhotosContext.Provider value={api}>
      {children}
    </StudentPhotosContext.Provider>
  );
};

/** In-memory photos for harness pages and tests. */
export const MemoryStudentPhotosProvider: React.FC<{
  initial?: Record<string, string>;
  children: React.ReactNode;
}> = ({ initial, children }) => {
  const [urls, setUrls] = useState<Record<string, string>>(initial ?? {});
  const api = useMemo<StudentPhotosApi>(
    () => ({
      status: 'ready',
      urlFor: (key) => urls[key],
      save: async (key, image) => {
        const small = await shrinkPhoto(image);
        const url = URL.createObjectURL(small);
        setUrls((prev) => ({ ...prev, [key]: url }));
      },
      remove: (key) => {
        setUrls((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
        return Promise.resolve();
      },
      dataUrlFor: async (key) => {
        const url = urls[key];
        if (!url) return undefined;
        if (url.startsWith('data:')) return url;
        const blob = await (await fetch(url)).blob();
        return blobToDataUrl(blob);
      },
    }),
    [urls]
  );
  return (
    <StudentPhotosContext.Provider value={api}>
      {children}
    </StudentPhotosContext.Provider>
  );
};
