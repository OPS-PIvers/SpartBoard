import { describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { readDocx } from '@/utils/quizDocumentImport/docxReader';
import { readOdt } from '@/utils/quizDocumentImport/odtReader';
import {
  DocumentTooLargeError,
  MAX_DOCUMENT_UNZIPPED_BYTES,
} from '@/utils/quizDocumentImport/limits';

async function bomb(path: string): Promise<Blob> {
  const zip = new JSZip();
  const chunk = 'a'.repeat(1024 * 1024);
  const parts = Math.ceil(MAX_DOCUMENT_UNZIPPED_BYTES / chunk.length) + 2;
  zip.file(path, Array.from({ length: parts }, () => chunk).join(''));
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}

describe('Word and OpenDocument unpacked-size budget', () => {
  it('stops reading a .docx whose document part unpacks past the limit', async () => {
    const file = await bomb('word/document.xml');
    expect(file.size).toBeLessThan(2 * 1024 * 1024);
    await expect(readDocx(file)).rejects.toBeInstanceOf(DocumentTooLargeError);
  }, 30_000);

  it('stops reading an .odt whose content part unpacks past the limit', async () => {
    const file = await bomb('content.xml');
    await expect(readOdt(file)).rejects.toBeInstanceOf(DocumentTooLargeError);
  }, 30_000);
});
