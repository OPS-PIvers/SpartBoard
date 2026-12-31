import type { ClassroomAttachmentLink } from '@/types';
import { getClassroomAttachments } from '@/utils/classroomAttachments';
import { qualifyClassId } from '@/functions/src/shared/districtClassId';
import type { GradebookKind } from '@/functions/src/shared/gradebookCore';

export type GradebookPushKind = Extract<
  GradebookKind,
  'quiz' | 'video-activity'
>;

export function isGradebookPushKind(
  kind: GradebookKind
): kind is GradebookPushKind {
  return kind === 'quiz' || kind === 'video-activity';
}

export type GradebookLmsLink =
  | { lms: 'classroom'; attachments: ClassroomAttachmentLink[] }
  | { lms: 'schoology'; mode: 'launch' }
  /** SpartBoard makes the gradebook column itself (SCHOOLOGY_TOOL_COLUMNS.md D9). */
  | { lms: 'schoology'; mode: 'tool-column'; columnExists: boolean }
  | null;

export interface SchoologyLinkedTargets {
  rosterIds: ReadonlySet<string>;
  classIds: ReadonlySet<string>;
}

export function schoologyLinkedTargets(
  rosters: readonly {
    id: string;
    ltiContextId?: string;
    classlinkClassId?: string;
    testClassId?: string;
  }[],
  orgId?: string | null
): SchoologyLinkedTargets {
  const rosterIds = new Set<string>();
  const classIds = new Set<string>();
  for (const r of rosters) {
    if (!r.ltiContextId) continue;
    rosterIds.add(r.id);
    for (const id of [r.classlinkClassId, r.testClassId]) {
      if (!id) continue;
      classIds.add(id);
      classIds.add(qualifyClassId(orgId, id));
    }
  }
  return { rosterIds, classIds };
}

export function readLmsLink(
  session: {
    classroomAttachments?: ClassroomAttachmentLink[] | null;
    classroomAttachment?: ClassroomAttachmentLink | null;
    ltiAttachment?: unknown;
    ltiToolColumn?: boolean;
    rosterIds?: string[];
    classIds?: string[];
  } | null,
  toolColumns: SchoologyLinkedTargets | null = null
): GradebookLmsLink {
  if (!session) return null;
  const attachments = getClassroomAttachments(session);
  if (attachments.length > 0) return { lms: 'classroom', attachments };
  if (session.ltiAttachment) return { lms: 'schoology', mode: 'launch' };
  if (
    toolColumns &&
    ((session.rosterIds ?? []).some((id) => toolColumns.rosterIds.has(id)) ||
      (session.classIds ?? []).some((id) => toolColumns.classIds.has(id)))
  ) {
    return {
      lms: 'schoology',
      mode: 'tool-column',
      columnExists: session.ltiToolColumn === true,
    };
  }
  return null;
}

export {
  buildGradebookPushPlan,
  schoologyMaxPoints,
  type GradebookPushCell,
  type GradebookPushPlan,
} from '@/functions/src/shared/gradebookCore';
