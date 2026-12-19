import { drivePreviewUrl } from '@/utils/driveAssetUpload';
import { storageObjectPath } from '@/utils/storageObjectPath';
import { driveFileIdFromUrl } from './pdfStrokes';

export type PdfFrameSrc =
  { trusted: true; src: string } | { trusted: false; src: string };

const DRIVE_HOST = 'drive.google.com';
const STORAGE_HOST = 'firebasestorage.googleapis.com';

function parseHttps(url: string): URL | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password
      ? parsed
      : null;
  } catch {
    return null;
  }
}

export function pdfFrameSrc(
  url: string,
  storageBucket: string | undefined
): PdfFrameSrc {
  const parsed = parseHttps(url);
  if (parsed?.hostname === DRIVE_HOST) {
    const fileId = driveFileIdFromUrl(parsed.href);
    if (fileId) return { trusted: true, src: drivePreviewUrl(fileId) };
  }
  if (
    parsed?.hostname === STORAGE_HOST &&
    !parsed.port &&
    storageBucket &&
    isPdfObject(parsed, storageBucket)
  ) {
    return { trusted: true, src: parsed.href };
  }
  return { trusted: false, src: url };
}

const PDF_OBJECT_PATH = /^(?:global_pdfs\/[^/]+|users\/[^/]+\/pdfs\/.+)$/;

function isPdfObject(url: URL, storageBucket: string): boolean {
  const objectPath = storageObjectPath(url.href, storageBucket);
  return !!objectPath && PDF_OBJECT_PATH.test(objectPath);
}
