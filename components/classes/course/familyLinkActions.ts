import {
  DeckStillPublicError,
  readDeckState,
  setDeckSharing,
  type DeckSharingDrive,
} from '@/utils/course/deckSharing';
import type { Course, SaveCourseRequest } from '@/functions/src/shared/course';
import type { UseCoursesResult } from '@/hooks/useCourses';

export type FamilyLinkProblem =
  | 'noDrive'
  /** Drive refused to make the deck public (a Workspace policy, say). */
  | 'shareFailed'
  /** The Course changed in another tab or control first. */
  | 'stale'
  | 'saveFailed'
  /** The link is off but the deck is still public (an inherited permission, say). */
  | 'stillPublic'
  /** The link is off but the deck's sharing could not be changed back. */
  | 'unshareFailed'
  /** The link is off but the deck stays public, because another Course's family link still shows it. */
  | 'deckStillUsed';

export interface FamilyLinkDeps {
  saveCourse: UseCoursesResult['saveCourse'];
  drive: DeckSharingDrive | null;
  domain: string | null;
  otherCourses?: () => Promise<Course[]>;
}

const save = (course: Course, on: boolean): SaveCourseRequest => ({
  action: 'save',
  course: {
    id: course.id,
    familyLinkOn: on,
    expectedUpdatedAt: course.updatedAt,
  },
});

async function removeAnyoneAccess(
  drive: DeckSharingDrive,
  fileId: string
): Promise<void> {
  const perms = await drive.listFilePermissions(fileId);
  for (const p of perms.filter((x) => x.type === 'anyone'))
    await drive.deletePermission(fileId, p.id);
}

const isStale = (err: unknown) => {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' && code.endsWith('failed-precondition');
};

export async function turnFamilyLinkOn(
  course: Course,
  deps: FamilyLinkDeps
): Promise<FamilyLinkProblem | null> {
  const fileId = course.agenda?.fileId;
  let madePublic = false;
  if (fileId) {
    if (!deps.drive || !deps.domain) return 'noDrive';
    try {
      const before = await readDeckState(deps.drive, fileId, deps.domain);
      await setDeckSharing(deps.drive, fileId, 'anyone', deps.domain);
      madePublic = before.sharing === 'private' || before.sharing === 'domain';
    } catch {
      return 'shareFailed';
    }
  }
  try {
    await deps.saveCourse(save(course, true));
    return null;
  } catch (err) {
    if (isStale(err)) return 'stale';
    if (madePublic && fileId && deps.drive)
      await removeAnyoneAccess(deps.drive, fileId).catch(() => undefined);
    return 'saveFailed';
  }
}

export async function turnFamilyLinkOff(
  course: Course,
  unshare: boolean,
  deps: FamilyLinkDeps
): Promise<FamilyLinkProblem | null> {
  try {
    await deps.saveCourse(save(course, false));
  } catch (err) {
    return isStale(err) ? 'stale' : 'saveFailed';
  }
  const fileId = course.agenda?.fileId;
  if (!unshare || !fileId) return null;
  if (!deps.drive || !deps.domain) return 'unshareFailed';
  try {
    const others = deps.otherCourses ? await deps.otherCourses() : [];
    if (
      others.some(
        (c) =>
          c.id !== course.id &&
          c.familyLink?.on === true &&
          c.agenda?.fileId === fileId
      )
    )
      return 'deckStillUsed';
  } catch {
    return 'unshareFailed';
  }
  try {
    await setDeckSharing(deps.drive, fileId, 'domain', deps.domain);
    return null;
  } catch (err) {
    return err instanceof DeckStillPublicError
      ? 'stillPublic'
      : 'unshareFailed';
  }
}
