export type DocumentKind =
  'pdf' | 'docx' | 'odt' | 'rtf' | 'examview' | 'cartridge' | 'image';

const DOCX_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const ODT_TYPE = 'application/vnd.oasis.opendocument.text';
const RTF_TYPES = new Set(['application/rtf', 'text/rtf', 'text/richtext']);
const IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/heic',
  'image/heif',
]);
const IMAGE_EXTENSION = /\.(jpe?g|png|heic|heif)$/;
const HEIC_EXTENSION = /\.(heic|heif)$/;

export function documentKind(
  file: File | Blob,
  name = ''
): DocumentKind | null {
  const fileName = (name || (file as File).name || '').toLowerCase();
  if (file.type === 'application/pdf' || fileName.endsWith('.pdf'))
    return 'pdf';
  if (file.type === DOCX_TYPE || fileName.endsWith('.docx')) return 'docx';
  if (file.type === ODT_TYPE || fileName.endsWith('.odt')) return 'odt';
  if (RTF_TYPES.has(file.type) || fileName.endsWith('.rtf')) return 'rtf';
  if (fileName.endsWith('.tst')) return 'examview';
  if (fileName.endsWith('.imscc') || fileName.endsWith('.zip'))
    return 'cartridge';
  if (IMAGE_TYPES.has(file.type) || IMAGE_EXTENSION.test(fileName))
    return 'image';
  return null;
}

export function isHeicFile(file: File | Blob, name = ''): boolean {
  const fileName = (name || (file as File).name || '').toLowerCase();
  return (
    file.type === 'image/heic' ||
    file.type === 'image/heif' ||
    HEIC_EXTENSION.test(fileName)
  );
}

export const UNREADABLE_FILE =
  'That file type can’t be read. Upload a PDF, a Word or OpenDocument file, a rich text file (.rtf), a Google Doc, an ExamView test (.tst), an LMS export (.imscc or .zip) or photos of the pages.';

export function titleFromFileName(name: string): string {
  const base = name
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .trim();
  return base || 'Imported Quiz';
}

export function isAiReadable(file: File | Blob, name = ''): boolean {
  const kind = documentKind(file, name);
  return kind === 'pdf' || kind === 'docx';
}
