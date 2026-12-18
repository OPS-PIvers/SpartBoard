import type { ClassroomAttachmentLink } from '@/types';

export function getClassroomAttachments(
  source:
    | {
        classroomAttachments?: ClassroomAttachmentLink[] | null;
        classroomAttachment?: ClassroomAttachmentLink | null;
      }
    | null
    | undefined
): ClassroomAttachmentLink[] {
  if (!source) return [];
  if (source.classroomAttachments && source.classroomAttachments.length > 0) {
    return source.classroomAttachments;
  }
  return source.classroomAttachment ? [source.classroomAttachment] : [];
}
