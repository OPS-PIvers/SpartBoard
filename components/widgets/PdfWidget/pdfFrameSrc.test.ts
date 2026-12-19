import { describe, expect, it } from 'vitest';
import { pdfFrameSrc } from './pdfFrameSrc';

const BUCKET = 'spartboard.firebasestorage.app';

describe('pdfFrameSrc', () => {
  it('trusts a Drive file and rebuilds its preview address', () => {
    expect(
      pdfFrameSrc('https://drive.google.com/file/d/abc_1-2/view?x=1', BUCKET)
    ).toEqual({
      trusted: true,
      src: 'https://drive.google.com/file/d/abc_1-2/preview',
    });
    expect(
      pdfFrameSrc('https://drive.google.com/open?id=abc123', BUCKET)
    ).toEqual({
      trusted: true,
      src: 'https://drive.google.com/file/d/abc123/preview',
    });
  });

  it.each([
    'global_pdfs%2Fa.pdf',
    'global_pdfs%2F1-Unit%203..final.pdf',
    'users%2Fu1%2Fpdfs%2F1-a.pdf',
  ])('trusts the PDF folder %s in the project bucket', (objectPath) => {
    const url = `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${objectPath}?alt=media&token=t`;
    expect(pdfFrameSrc(url, BUCKET)).toEqual({ trusted: true, src: url });
  });

  it.each([
    'https://evil.example/page.html',
    'https://evil.example/?u=drive.google.com/file/d/abc/preview',
    'https://drive.google.com.evil.example/file/d/abc/preview',
    'http://drive.google.com/file/d/abc/preview',
    'https://user:pw@drive.google.com/file/d/abc/preview',
    'https://drive.google.com/url?q=https://evil.example',
    'https://firebasestorage.googleapis.com/v0/b/other-bucket/o/a.pdf',
    `https://firebasestorage.googleapis.com/v0/b/${BUCKET}evil/o/a.pdf`,
    `https://firebasestorage.googleapis.com:8443/v0/b/${BUCKET}/o/global_pdfs%2Fa.pdf`,
    `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/activity_wall_media%2Fs%2Fx%2Fpage.html`,
    `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/users%2Fu1%2Fpdfs%2F..%2Fstickers%2Fa.html`,
    'data:text/html,<script>top.location="https://evil.example"</script>',
    '/admin',
    'not a url',
  ])('does not trust %s', (url) => {
    expect(pdfFrameSrc(url, BUCKET).trusted).toBe(false);
  });

  it('trusts no Storage address when the bucket is unknown', () => {
    expect(
      pdfFrameSrc(
        'https://firebasestorage.googleapis.com/v0/b/undefined/o/a.pdf',
        undefined
      ).trusted
    ).toBe(false);
  });
});
