import { httpsCallable, type Functions } from 'firebase/functions';
import { doc, updateDoc, type Firestore } from 'firebase/firestore';
import type { ClassroomAttachmentLink } from '@/types';

export type AssignRunnerKind = 'quiz' | 'va';

export interface AssignToClassroomArgs {
  accessToken: string;
  courseId: string;
  origin: string;
  kind: AssignRunnerKind;
  quizCode?: string;
  sessionId: string;
  title: string;
  description?: string;
  maxPoints?: number;
  dueAt?: number | null;
  dueHasTime?: boolean;
}

export interface AssignToClassroomResult {
  courseWorkId: string;
  attachmentId: string | null;
  mode: 'addon' | 'link';
  maxPoints: number;
  dueAt: number | null;
}

export async function assignToClassroom(
  functions: Functions,
  args: AssignToClassroomArgs
): Promise<AssignToClassroomResult> {
  const callable = httpsCallable<
    AssignToClassroomArgs,
    AssignToClassroomResult
  >(functions, 'assignToClassroomV1');
  const { data } = await callable(args);
  return data;
}

export function buildClassroomAttachmentLink(
  result: AssignToClassroomResult,
  courseId: string
): ClassroomAttachmentLink | null {
  if (result.mode !== 'addon' || !result.attachmentId) return null;
  return {
    attachmentId: result.attachmentId,
    courseId,
    itemId: result.courseWorkId,
    maxPoints: result.maxPoints,
    attachedAt: Date.now(),
    ownsCourseWork: true,
  };
}

export async function persistClassroomAttachmentLinks(
  db: Firestore,
  kind: AssignRunnerKind,
  sessionId: string,
  uid: string,
  links: ClassroomAttachmentLink[]
): Promise<void> {
  if (links.length === 0) return;
  const sessionCollection =
    kind === 'va' ? 'video_activity_sessions' : 'quiz_sessions';
  const assignmentCollection =
    kind === 'va' ? 'video_activity_assignments' : 'quiz_assignments';
  await updateDoc(doc(db, sessionCollection, sessionId), {
    classroomAttachments: links,
    classroomAttachment: links[0],
  });
  await updateDoc(doc(db, 'users', uid, assignmentCollection, sessionId), {
    classroomAttachments: links,
    classroomAttachment: links[0],
    updatedAt: Date.now(),
  });
}

export async function persistClassroomAttachmentLink(
  db: Firestore,
  kind: AssignRunnerKind,
  sessionId: string,
  uid: string,
  link: ClassroomAttachmentLink
): Promise<void> {
  await persistClassroomAttachmentLinks(db, kind, sessionId, uid, [link]);
}
