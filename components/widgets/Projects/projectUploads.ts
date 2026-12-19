import type { ProjectUpload } from '@/types';

export const PROJECT_UPLOAD_MAX_BYTES = 25 * 1024 * 1024;

const ALLOWED_PREFIXES = ['image/', 'audio/', 'video/'] as const;
const ALLOWED_EXACT = [
  'text/plain',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
] as const;

export const PROJECT_UPLOAD_ACCEPT = [
  'image/*',
  'audio/*',
  'video/*',
  '.txt',
  '.pdf',
  '.docx',
  '.pptx',
  '.xlsx',
].join(',');

export const isAllowedProjectUploadType = (contentType: string): boolean => {
  const type = contentType.toLowerCase();
  return (
    ALLOWED_PREFIXES.some((prefix) => type.startsWith(prefix)) ||
    ALLOWED_EXACT.includes(type as (typeof ALLOWED_EXACT)[number])
  );
};

export function validateProjectUpload(file: File): string | null {
  if (!isAllowedProjectUploadType(file.type)) {
    return 'Choose an image, audio, video, PDF, text or Office file.';
  }
  if (file.size >= PROJECT_UPLOAD_MAX_BYTES) {
    return `Files must be smaller than ${Math.round(
      PROJECT_UPLOAD_MAX_BYTES / (1024 * 1024)
    )} MB.`;
  }
  return null;
}

export const projectUploadStoragePath = (
  runId: string,
  groupId: string,
  uploadId: string,
  fileName: string
): string => `project_uploads/${runId}/${groupId}/${uploadId}/${fileName}`;

export const uploadArchiveLabel = (upload: ProjectUpload): string => {
  switch (upload.archiveStatus) {
    case 'archived':
      return 'Saved to Drive';
    case 'syncing':
      return 'Saving to Drive…';
    case 'failed':
      return 'Drive save failed, retrying';
    case 'lost':
      return 'Drive save gave up';
    default:
      return 'Uploaded';
  }
};

export const sortUploads = (uploads: ProjectUpload[]): ProjectUpload[] =>
  [...uploads].sort((a, b) => b.uploadedAt - a.uploadedAt);
