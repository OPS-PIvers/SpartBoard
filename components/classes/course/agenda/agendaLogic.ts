import {
  isDriveFileId,
  type Course,
  type CourseDeckCheck,
  type CourseDeckSharing,
  type CourseInput,
} from '@/functions/src/shared/course';
import type { CourseGroup } from '@/utils/course/courseGroups';
import type { CourseRoster } from '../types';

export const DECK_CHECK_REFRESH_MS = 6 * 60 * 60 * 1000;

export function neededSharing(
  course: Pick<Course, 'familyLink'> | null
): 'domain' | 'anyone' {
  return course?.familyLink?.on ? 'anyone' : 'domain';
}

export type SharingProblem = 'students' | 'families' | 'unknown' | null;

export function sharingProblem(
  sharing: CourseDeckSharing | null,
  needed: 'domain' | 'anyone'
): SharingProblem {
  if (sharing === null) return null;
  if (sharing === 'unknown') return 'unknown';
  if (sharing === 'private') return 'students';
  if (needed === 'anyone' && sharing !== 'anyone') return 'families';
  return null;
}

export function shouldRecordCheck(
  previous: CourseDeckCheck | null,
  next: { sharing: CourseDeckSharing; modifiedAt: number | null },
  now: number
): boolean {
  if (!previous) return true;
  if (next.modifiedAt === null && previous.modifiedAt !== null) return false;
  if (previous.sharing !== next.sharing) return true;
  if (previous.modifiedAt !== next.modifiedAt) return true;
  return now - previous.checkedAt >= DECK_CHECK_REFRESH_MS;
}

export function courseSaveInput(
  group: CourseGroup<CourseRoster>,
  patch: Pick<CourseInput, 'agenda' | 'pinnedLinks'>
): CourseInput {
  if (group.course) {
    return {
      id: group.course.id,
      expectedUpdatedAt: group.course.updatedAt,
      ...patch,
    };
  }
  const roster = group.rosters[0];
  return {
    name: roster.name,
    rosterIds: group.rosters.map((r) => r.id),
    ...patch,
  };
}

export function classPageLink(
  course: Pick<Course, 'linkId' | 'rosterClassIds'> | null,
  origin: string
): string | null {
  if (!course?.linkId) return null;
  if (Object.keys(course.rosterClassIds ?? {}).length === 0) return null;
  return `${origin}/my-assignments/course/${encodeURIComponent(course.linkId)}`;
}

export function deckUrl(fileId: string): string {
  return `https://docs.google.com/presentation/d/${encodeURIComponent(fileId)}/edit`;
}

export function slidesIdFromText(text: string): string | null {
  const typed = text.trim();
  if (typed.length >= 25 && isDriveFileId(typed)) return typed;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(typed) ? typed : `https://${typed}`);
  } catch {
    return null;
  }
  if (url.hostname !== 'docs.google.com') return null;
  const match = /^\/presentation(?:\/u\/\d+)?\/d\/([^/]+)/.exec(url.pathname);
  const id = match?.[1];
  return id && id !== 'e' && isDriveFileId(id) ? id : null;
}
