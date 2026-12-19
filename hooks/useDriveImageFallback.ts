import { useContext, useEffect, useState } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { DRIVE_API_URL, DriveSession } from '@/utils/driveRequest';
import { isActiveDocumentType } from '@/utils/quizDocumentImport/rasterPicture';

const LH3_DRIVE_URL =
  /^https:\/\/lh3\.googleusercontent\.com\/d\/([\w-]+)(?:=[\w-]*)?$/;

const blobUrls = new Map<string, Promise<string | null>>();

export const lh3DriveFileId = (url: string | undefined): string | null =>
  url ? (LH3_DRIVE_URL.exec(url.trim())?.[1] ?? null) : null;

const downloadAsBlobUrl = (
  fileId: string,
  token: string
): Promise<string | null> => {
  const cached = blobUrls.get(fileId);
  if (cached) return cached;
  const pending = new DriveSession(token)
    .request(`${DRIVE_API_URL}/files/${encodeURIComponent(fileId)}?alt=media`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    .then(async (res) => {
      if (!res.ok) throw new Error(`Drive image fetch ${res.status}`);
      const blob = await res.blob();
      if (!blob.type.startsWith('image/') || isActiveDocumentType(blob.type))
        return null;
      return URL.createObjectURL(blob);
    })
    .catch((err: unknown) => {
      blobUrls.delete(fileId);
      console.warn('[DriveImage] Fallback download failed:', err);
      return null;
    });
  blobUrls.set(fileId, pending);
  return pending;
};

export function useDriveImageFallback(src: string | undefined): {
  src: string | undefined;
  onError: () => void;
} {
  const token = useContext(AuthContext)?.googleAccessToken ?? null;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<{ for: string; url: string } | null>(
    null
  );

  const fileId = failedSrc === src ? lh3DriveFileId(src) : null;
  useEffect(() => {
    if (!src || !fileId || !token) return;
    let cancelled = false;
    void downloadAsBlobUrl(fileId, token).then((url) => {
      if (!cancelled && url) setLoaded({ for: src, url });
    });
    return () => {
      cancelled = true;
    };
  }, [src, fileId, token]);

  const onError = () => {
    if (src && loaded?.for !== src) setFailedSrc(src);
  };

  return { src: loaded && loaded.for === src ? loaded.url : src, onError };
}

export const __resetDriveImageFallbackForTests = (): void => {
  blobUrls.clear();
};
