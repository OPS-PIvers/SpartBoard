import { doc, setDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { NotebookItem } from '@/types';
import type { ParsedNotebook } from './notebookParser';
import { settleAll } from './settleAll';

export interface NotebookStorage {
  uploadFile: (path: string, file: File) => Promise<string>;
  deleteFile: (pathOrUrl: string) => Promise<void>;
}

const uploadBatch = async (
  storage: NotebookStorage,
  items: { blob: Blob; extension: string }[],
  basePath: string,
  namePrefix: string,
  uploadedPaths: string[]
): Promise<{ url: string; path: string }[]> =>
  settleAll(
    items.map(async (item, index) => {
      const fileName = `${namePrefix}${index}.${item.extension}`;
      const path = `${basePath}/${fileName}`;
      const url = await storage.uploadFile(
        path,
        new File([item.blob], fileName, { type: item.blob.type })
      );
      uploadedPaths.push(path);
      return { url, path };
    })
  );

export const uploadParsedNotebook = async (
  userId: string,
  parsed: ParsedNotebook,
  storage: NotebookStorage
): Promise<NotebookItem> => {
  const { title, pages, assets, sections, objectLinks, hiddenPages } = parsed;
  const notebookId = crypto.randomUUID();
  const notebookPath = `users/${userId}/notebooks/${notebookId}`;
  const uploadedStoragePaths: string[] = [];

  try {
    const [uploadedPages, uploadedAssets] = await settleAll([
      uploadBatch(storage, pages, notebookPath, 'page', uploadedStoragePaths),
      uploadBatch(
        storage,
        assets ?? [],
        `${notebookPath}/assets`,
        'asset',
        uploadedStoragePaths
      ),
    ]);

    const notebook: NotebookItem = {
      id: notebookId,
      title,
      pageUrls: uploadedPages.map((p) => p.url),
      pagePaths: uploadedPages.map((p) => p.path),
      assetUrls: uploadedAssets.map((a) => a.url),
      createdAt: Date.now(),
      ...(sections && sections.length > 0 ? { sections } : {}),
      ...(objectLinks && objectLinks.length > 0 ? { objectLinks } : {}),
      ...(hiddenPages && hiddenPages.length > 0 ? { hiddenPages } : {}),
    };

    await setDoc(doc(db, 'users', userId, 'notebooks', notebookId), notebook);
    return notebook;
  } catch (err) {
    await Promise.all(
      uploadedStoragePaths.map((p) =>
        storage.deleteFile(p).catch((e) => console.error(e))
      )
    );
    throw err;
  }
};
