/**
 * What the reader will take on (docs/plans/shipped/QUIZ_DOCUMENT_IMPORT.md D18).
 * Its own module so the PDF reader can refuse an over-long document the
 * moment it knows the page count, without importing the front door.
 */

export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;
export const MAX_DOCUMENT_PAGES = 20;
/** A file split into versions may run longer, as on the server (QUIZ_IMPORT_VERSIONS V12). */
export const MAX_VERSIONED_DOCUMENT_PAGES = 40;
/** An LMS export is a zip, so its unpacked size needs its own ceiling. */
export const MAX_CARTRIDGE_UNZIPPED_BYTES = 100 * 1024 * 1024;
/** Word and OpenDocument files are zips too, so their unpacked parts share one ceiling. */
export const MAX_DOCUMENT_UNZIPPED_BYTES = 100 * 1024 * 1024;
/** The message when a Word or OpenDocument file unpacks past its ceiling. */
export const DOCUMENT_UNZIP_TOO_LARGE =
  'This file is too large to import. Split it into smaller files and import them one at a time.';

/** Thrown before the document is read, so an oversized file costs nothing. */
export class DocumentTooLargeError extends Error {}

/** Over the plain reader's page count; the AI reader may still open the file. */
export class PageLimitError extends DocumentTooLargeError {}

/** ExamView keeps pictures as raw bitmaps, so its own test files run large. */
export const MAX_EXAMVIEW_TEST_BYTES = 64 * 1024 * 1024;

/** The byte budget for an import whose test is this kind of file. */
export const byteLimitFor = (kind: string | null): number =>
  kind === 'examview' ? MAX_EXAMVIEW_TEST_BYTES : MAX_DOCUMENT_BYTES;

/**
 * D18's budget is per import, not per file, so a test and its key file share
 * one allowance. Pass every file the import will read.
 */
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

/** Whether a Google Doc's PDF export is too long, or unreadable, for the plain reader; the Word export has no page limit. */
export async function needsWordExport(
  countPages: () => Promise<number>
): Promise<boolean> {
  try {
    return (await countPages()) > MAX_DOCUMENT_PAGES;
  } catch {
    return true;
  }
}
