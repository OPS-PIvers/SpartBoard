import { describe, expect, it } from 'vitest';
import { openedPdf, PDF_HAS_PASSWORD, PDF_UNOPENABLE } from './pdfOpenError';

const named = (name: string, message: string) =>
  Object.assign(new Error(message), { name });

describe('openedPdf', () => {
  it.each([
    ['InvalidPDFException', 'Invalid PDF structure.'],
    ['UnknownErrorException', 'bad XRef entry'],
  ])('replaces %s with one plain message', async (name, message) => {
    await expect(
      openedPdf(Promise.reject(named(name, message)))
    ).rejects.toThrow(PDF_UNOPENABLE);
  });

  it('says a locked PDF has a password', async () => {
    await expect(
      openedPdf(Promise.reject(named('PasswordException', 'No password given')))
    ).rejects.toThrow(PDF_HAS_PASSWORD);
  });

  it('leaves other failures alone', async () => {
    await expect(
      openedPdf(Promise.reject(new Error('Loading chunk failed')))
    ).rejects.toThrow('Loading chunk failed');
  });

  it('matches what pdf.js throws for a damaged file', async () => {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const task = pdfjs.getDocument({
      data: new TextEncoder().encode('not a pdf'),
    });
    await expect(openedPdf(task.promise)).rejects.toThrow(PDF_UNOPENABLE);
    await task.destroy();
  });
});
