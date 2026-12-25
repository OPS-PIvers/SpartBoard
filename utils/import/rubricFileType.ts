const DOCX =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const BY_EXTENSION: Readonly<Record<string, string>> = {
  pdf: 'application/pdf',
  docx: DOCX,
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  heif: 'image/heif',
};

const READABLE = new Set(Object.values(BY_EXTENSION));

export const RUBRIC_FILE_ACCEPT = [
  ...Object.keys(BY_EXTENSION).map((e) => `.${e}`),
  ...READABLE,
].join(',');

export function rubricFileType(
  file: Pick<File, 'name' | 'type'>
): string | null {
  if (READABLE.has(file.type)) return file.type;
  const ext = file.name.toLowerCase().split('.').pop() ?? '';
  return BY_EXTENSION[ext] ?? null;
}
