import { useCallback } from 'react';
import { addDoc, collection, doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { useStorage } from '@/hooks/useStorage';
import { NotebookItem, SharedNotebook } from '@/types';
import { storageObjectPath } from '@/utils/storageObjectPath';
import { settleAll } from '@/utils/settleAll';

const extForBlob = (blob: Blob, fallback: string): string => {
  const subtype = blob.type.split('/')[1] ?? '';
  if (!subtype) return fallback;
  return subtype.replace('+xml', '').split(';')[0] || fallback;
};

const isAppStorageUrl = (url: string): boolean => {
  if (!/^https:/i.test(url)) return false;
  const path = storageObjectPath(
    url,
    (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined) ?? ''
  );
  return !!path && path.startsWith('users/');
};

const isNotebookFileType = (type: string): boolean => {
  const mime = type.split(';')[0].trim().toLowerCase();
  return (
    mime === '' ||
    mime === 'application/octet-stream' ||
    mime.startsWith('image/')
  );
};

export const useNotebookSharing = () => {
  const { user } = useAuth();
  const { uploadFile, deleteFile } = useStorage();

  const shareNotebook = useCallback(
    async (notebook: NotebookItem): Promise<string> => {
      if (!user) throw new Error('Not authenticated');
      const payload: SharedNotebook = {
        title: notebook.title,
        pageUrls: notebook.pageUrls,
        assetUrls: notebook.assetUrls ?? [],
        originalAuthor: user.uid,
        sharedAt: Date.now(),
        ...(notebook.sections && notebook.sections.length > 0
          ? { sections: notebook.sections }
          : {}),
        ...(notebook.objectLinks && notebook.objectLinks.length > 0
          ? { objectLinks: notebook.objectLinks }
          : {}),
        ...(notebook.hiddenPages && notebook.hiddenPages.length > 0
          ? { hiddenPages: notebook.hiddenPages }
          : {}),
      };
      const ref = await addDoc(collection(db, 'shared_notebooks'), payload);
      return `${window.location.origin}/share/notebook/${ref.id}`;
    },
    [user]
  );

  const importSharedNotebookCopy = useCallback(
    async (shareId: string): Promise<string> => {
      if (!user) throw new Error('Not authenticated');
      const snap = await getDoc(doc(db, 'shared_notebooks', shareId));
      if (!snap.exists()) throw new Error('Shared notebook not found');
      const shared = snap.data() as SharedNotebook;

      const newId = crypto.randomUUID();
      const basePath = `users/${user.uid}/notebooks/${newId}`;

      const uploadedStoragePaths: string[] = [];

      try {
        const copyBlobs = async (
          urls: string[],
          prefix: string,
          sub: string,
          fallbackExt: string
        ) =>
          settleAll(
            urls.map(async (url, i) => {
              if (!isAppStorageUrl(url)) {
                throw new Error('This shared notebook could not be imported.');
              }
              const res = await fetch(url);
              if (!res.ok) throw new Error(`Failed to fetch ${prefix}${i}`);
              const blob = await res.blob();
              if (!isNotebookFileType(blob.type)) {
                throw new Error('This shared notebook could not be imported.');
              }
              const ext = extForBlob(blob, fallbackExt);
              const fileName = `${prefix}${i}.${ext}`;
              const path = `${basePath}${sub}/${fileName}`;
              const file = new File([blob], fileName, { type: blob.type });
              const newUrl = await uploadFile(path, file);
              uploadedStoragePaths.push(path);
              return { url: newUrl, path };
            })
          );

        const [pages, assets] = await settleAll([
          copyBlobs(shared.pageUrls ?? [], 'page', '', 'svg'),
          copyBlobs(shared.assetUrls ?? [], 'asset', '/assets', 'webp'),
        ]);

        const notebook: NotebookItem = {
          id: newId,
          title: shared.title ?? 'Shared Notebook',
          pageUrls: pages.map((p) => p.url),
          pagePaths: pages.map((p) => p.path),
          assetUrls: assets.map((a) => a.url),
          createdAt: Date.now(),
          ...(shared.sections && shared.sections.length > 0
            ? { sections: shared.sections }
            : {}),
          ...(shared.objectLinks && shared.objectLinks.length > 0
            ? { objectLinks: shared.objectLinks }
            : {}),
          ...(shared.hiddenPages && shared.hiddenPages.length > 0
            ? { hiddenPages: shared.hiddenPages }
            : {}),
        };

        await setDoc(doc(db, 'users', user.uid, 'notebooks', newId), notebook);
        return newId;
      } catch (err) {
        if (uploadedStoragePaths.length > 0) {
          await Promise.all(
            uploadedStoragePaths.map((p) =>
              deleteFile(p).catch((e) => console.error(e))
            )
          );
        }
        throw err;
      }
    },
    [user, uploadFile, deleteFile]
  );

  return { shareNotebook, importSharedNotebookCopy };
};
