import {
  cleanCourseAgenda,
  cleanCourseText,
  cleanPinnedLinks,
  COURSE_MAX_NAME_LENGTH,
  isCourseDocId,
  type FamilyPage,
} from '@/functions/src/shared/course';

export const FAMILY_PATH_PREFIX = '/family/';

export function parseFamilyPath(pathname: string): string | null {
  const match = /^\/family\/([^/]+)\/?$/.exec(pathname);
  if (!match) return null;
  let id: string;
  try {
    id = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  return isCourseDocId(id) ? id : null;
}

export function familyPageUrl(origin: string, shareId: string): string {
  return `${origin}${FAMILY_PATH_PREFIX}${encodeURIComponent(shareId)}`;
}

export function readFamilyPage(data: unknown): FamilyPage | null {
  if (!data || typeof data !== 'object') return null;
  const raw = data as Record<string, unknown>;
  const courseName = cleanCourseText(raw.courseName, COURSE_MAX_NAME_LENGTH);
  if (!courseName) return null;
  return {
    courseName,
    teacherName: cleanCourseText(raw.teacherName, COURSE_MAX_NAME_LENGTH),
    agenda: cleanCourseAgenda(raw.agenda),
    pinnedLinks: cleanPinnedLinks(raw.pinnedLinks),
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
  };
}

export function deckEmbedUrl(fileId: string): string {
  return `https://docs.google.com/presentation/d/${fileId}/preview`;
}

export function deckOpenUrl(fileId: string): string {
  return `https://docs.google.com/presentation/d/${fileId}/edit?usp=sharing`;
}
