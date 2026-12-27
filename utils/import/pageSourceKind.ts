export const PPTX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.presentationml.presentation';

export type PageSourceKind = 'pdf' | 'pptx';

const lower = (name: string) => name.toLowerCase();

export function pageSourceKind(file: {
  name: string;
  type?: string;
}): PageSourceKind | null {
  if (file.type === 'application/pdf' || lower(file.name).endsWith('.pdf')) {
    return 'pdf';
  }
  if (file.type === PPTX_MIME_TYPE || lower(file.name).endsWith('.pptx')) {
    return 'pptx';
  }
  return null;
}
