export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;
export const MAX_DOCUMENT_PAGES = 20;
export const MAX_VERSIONED_DOCUMENT_PAGES = 40;
export const MAX_CARTRIDGE_UNZIPPED_BYTES = 100 * 1024 * 1024;
export const MAX_DOCUMENT_UNZIPPED_BYTES = 100 * 1024 * 1024;
export const DOCUMENT_UNZIP_TOO_LARGE =
  'This file is too large to import. Split it into smaller files and import them one at a time.';

export class DocumentTooLargeError extends Error {}

export class PageLimitError extends DocumentTooLargeError {}

export const MAX_EXAMVIEW_TEST_BYTES = 64 * 1024 * 1024;

export const byteLimitFor = (kind: string | null): number =>
  kind === 'examview' ? MAX_EXAMVIEW_TEST_BYTES : MAX_DOCUMENT_BYTES;

export function assertWithinByteLimit(...files: Blob[]): void {
  assertWithinByteLimitOf(MAX_DOCUMENT_BYTES, files);
}

export function assertWithinByteLimitOf(
  maxBytes: number,
  files: readonly Blob[]
): void {
  const total = files.reduce((sum, file) => sum + file.size, 0);
  if (total > maxBytes) {
    const mb = Math.round(maxBytes / 1024 / 1024);
    throw new DocumentTooLargeError(
      files.length > 1
        ? `The test and its answer key come to more than ${mb} MB together. Split them into smaller files and import them one at a time.`
        : `This file is larger than ${mb} MB. Split it into smaller files and import them one at a time.`
    );
  }
}

export function assertWithinPageLimit(
  pageCount: number,
  maxPages: number = MAX_DOCUMENT_PAGES
): void {
  if (pageCount > maxPages) {
    throw new PageLimitError(
      `This file is ${pageCount} pages. Split it into files of ${maxPages} pages or fewer and import them one at a time.`
    );
  }
}

export async function needsWordExport(
  countPages: () => Promise<number>
): Promise<boolean> {
  try {
    return (await countPages()) > MAX_DOCUMENT_PAGES;
  } catch {
    return true;
  }
}
