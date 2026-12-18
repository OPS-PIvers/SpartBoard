import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import { uploadDriveAsset } from '@/utils/driveAssetUpload';
import {
  PHOTO_PROP,
  STUDENT_PHOTO_FOLDER,
  StudentPhotosContext,
  blobToDataUrl,
  shrinkPhoto,
  NO_PHOTOS,
  type PhotoStatus,
  type StudentPhotosApi,
} from './photoUtils';

interface PhotoEntry {
  fileId: string;
  blob?: Blob;
  url?: string;
}

// Blob URLs live for the page so switching boards doesn't download again.
const loaded = new Map<string, { blob: Blob; url: string }>();

/** Frees a replaced or removed photo's blob URL. */
const forget = (entry: PhotoEntry) => {
  loaded.delete(entry.fileId);
  if (entry.url) URL.revokeObjectURL(entry.url);
};

/** Loads and saves the teacher's student photos, kept private in their Drive. */
export const DriveStudentPhotosProvider: React.FC<{
  enabled: boolean;
  children: React.ReactNode;
}> = ({ enabled, children }) => {
  const { driveService } = useGoogleDrive();
  const [entries, setEntries] = useState<Map<string, PhotoEntry> | null>(null);
  const [status, setStatus] = useState<PhotoStatus>('off');
  // Read by save and remove, so two quick saves never both miss the older file.
  const entriesRef = useRef(entries);
  useLayoutEffect(() => {
    entriesRef.current = entries;
  });

  useEffect(() => {
    if (!enabled || !driveService) return;
    let cancelled = false;
    void (async () => {
      setStatus('loading');
      try {
        const files =
          await driveService.listAppFolderFiles(STUDENT_PHOTO_FOLDER);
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
        // A photo saved while this list loaded is newer than what Drive listed.
        setEntries((prev) => {
          const merged = new Map(next);
          for (const [k, v] of prev ?? []) merged.set(k, v);
          return merged;
        });
        setStatus('ready');
      } catch (err) {
        console.warn('[StudentPhotos] Student photos failed to load', err);
        if (!cancelled) setStatus('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [enabled, driveService]);

  // Saves for one photo key run one after another, so each sees the previous file.
  const saveChains = useRef(new Map<string, Promise<unknown>>());

  const saveNow = useCallback(
    async (key: string, image: Blob, nameHint: string) => {
      if (!driveService) throw new Error('Connect Google Drive to add photos.');
      const small = await shrinkPhoto(image);
      const old = entriesRef.current?.get(key);
      const file = await uploadDriveAsset(driveService, {
        blob: small,
        name: `${nameHint || 'Student'} photo.jpg`,
        folder: STUDENT_PHOTO_FOLDER,
        appProperties: { [PHOTO_PROP]: key },
        audience: 'private',
      });
      const url = URL.createObjectURL(small);
      loaded.set(file.id, { blob: small, url });
      const next = new Map(entriesRef.current ?? []);
      next.set(key, { fileId: file.id, blob: small, url });
      entriesRef.current = next;
      setEntries(next);
      setStatus('ready');
      if (old) {
        forget(old);
        await driveService.deleteFile(old.fileId).catch(() => undefined);
      }
    },
    [driveService]
  );

  const enqueue = useCallback(<T,>(key: string, task: () => Promise<T>) => {
    const prev = saveChains.current.get(key) ?? Promise.resolve();
    const run = prev.catch(() => undefined).then(task);
    saveChains.current.set(key, run);
    return run;
  }, []);

  const save = useCallback(
    (key: string, image: Blob, nameHint: string) =>
      enqueue(key, () => saveNow(key, image, nameHint)),
    [enqueue, saveNow]
  );

  const removeNow = useCallback(
    async (key: string) => {
      const old = entriesRef.current?.get(key);
      if (!old || !driveService) return;
      await driveService.deleteFile(old.fileId);
      const next = new Map(entriesRef.current ?? []);
      next.delete(key);
      entriesRef.current = next;
      setEntries(next);
      forget(old);
    },
    [driveService]
  );

  const remove = useCallback(
    (key: string) => enqueue(key, () => removeNow(key)),
    [enqueue, removeNow]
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

declare global {
  interface Window {
    /** Dev harness only: photo URLs by photo key. */
    __seatingDemoPhotos?: Record<string, string>;
  }
}

/** The teacher's student photos for any surface; harness pages get in-memory demo photos. */
export const StudentPhotosProvider: React.FC<{
  enabled: boolean;
  children: React.ReactNode;
}> = ({ enabled, children }) => {
  const demo = import.meta.env.DEV ? window.__seatingDemoPhotos : undefined;
  if (demo && enabled)
    return (
      <MemoryStudentPhotosProvider initial={demo}>
        {children}
      </MemoryStudentPhotosProvider>
    );
  return (
    <DriveStudentPhotosProvider enabled={enabled}>
      {children}
    </DriveStudentPhotosProvider>
  );
};
