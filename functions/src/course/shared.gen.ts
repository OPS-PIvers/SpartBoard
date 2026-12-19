// Generated from utils/course/contract.ts by tests/courseSharedCopy.test.ts; rerun it with UPDATE_COURSE_SHARED_COPY=1.
export const COURSES_SUBCOLLECTION = 'courses';
export const CLASS_PAGES_COLLECTION = 'class_pages';
export const CLASS_PAGE_TEACHERS_SUBCOLLECTION = 'teachers';
export const COURSE_PAGE_LINKS_COLLECTION = 'course_page_links';
export const FAMILY_PAGES_COLLECTION = 'family_pages';

export const COURSE_MAX_NAME_LENGTH = 100;
export const COURSE_MAX_CLASSES = 30;
export const COURSE_MAX_PINNED_LINKS = 6;
export const COURSE_MAX_LINK_TITLE_LENGTH = 80;
export const COURSE_MAX_LINK_URL_LENGTH = 2000;
export const COURSE_MAX_AGENDA_TITLE_LENGTH = 200;
export const COURSE_MIN_AGENDA_ASPECT = 0.2;
export const COURSE_MAX_AGENDA_ASPECT = 5;
export const COURSE_MAX_FORMER_LINKS = 20;
export const COURSE_MAX_PER_TEACHER = 100;

export interface CoursePinnedLink {
  title: string;
  url: string;
}

export interface CourseAgenda {
  fileId: string;
  title: string;
  aspect?: number;
}

export type CourseDeckSharing = 'private' | 'domain' | 'anyone' | 'unknown';

export interface CourseDeckCheck {
  checkedAt: number;
  modifiedAt: number | null;
  sharing: CourseDeckSharing;
}

export interface CourseFamilyLink {
  shareId: string;
  on: boolean;
}

export interface Course {
  id: string;
  name: string;
  teacherName: string;
  rosterIds: string[];
  agenda: CourseAgenda | null;
  pinnedLinks: CoursePinnedLink[];
  familyLink: CourseFamilyLink | null;
  linkId: string;
  formerLinkIds: string[];
  formerShareIds: string[];
  rosterClassIds: Record<string, string>;
  deckCheck: CourseDeckCheck | null;
  createdAt: number;
  updatedAt: number;
}

export interface ClassPageCopy {
  courseName: string;
  teacherName: string;
  agenda: CourseAgenda | null;
  pinnedLinks: CoursePinnedLink[];
  linkId: string;
  updatedAt: number;
}

export interface CoursePageLink {
  classIds: string[];
}

export interface FamilyPage {
  courseName: string;
  teacherName: string;
  agenda: CourseAgenda | null;
  pinnedLinks: CoursePinnedLink[];
  updatedAt: number;
}

export interface CourseInput {
  id?: string;
  name?: string;
  rosterIds?: string[];
  agenda?: CourseAgenda | null;
  pinnedLinks?: CoursePinnedLink[];
  familyLinkOn?: boolean;
  expectedUpdatedAt?: number;
}

export type SaveCourseRequest =
  | { action: 'save'; course: CourseInput }
  /** D5: the roster becomes its own Course with a copy of the Agenda and pinned links. */
  | { action: 'unlink'; courseId: string; rosterId: string }
  | { action: 'delete'; courseId: string }
  /** D24: records the deck's sharing and last-modified time. */
  | {
      action: 'recordDeckCheck';
      courseId: string;
      modifiedAt: number | null;
      sharing: CourseDeckSharing;
    };

export interface SaveCourseReply {
  courseId: string | null;
  rostersWithoutClassPage: string[];
  classLinkUnavailable: boolean;
}

export const COURSE_DECK_SHARING: readonly CourseDeckSharing[] = [
  'private',
  'domain',
  'anyone',
  'unknown',
];

export function isDriveFileId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{10,200}$/.test(value);
}

export function isCourseDocId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

export function cleanCourseText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ').slice(0, max);
}

export function cleanPinnedLinkUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text || text.length > COURSE_MAX_LINK_URL_LENGTH) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if (!url.hostname || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function cleanPinnedLinks(value: unknown): CoursePinnedLink[] {
  if (!Array.isArray(value)) return [];
  const out: CoursePinnedLink[] = [];
  for (const raw of value) {
    if (out.length >= COURSE_MAX_PINNED_LINKS) break;
    if (!raw || typeof raw !== 'object') continue;
    const link = raw as Record<string, unknown>;
    const url = cleanPinnedLinkUrl(link.url);
    if (!url) continue;
    const title =
      cleanCourseText(link.title, COURSE_MAX_LINK_TITLE_LENGTH) ||
      new URL(url).hostname;
    out.push({ title, url });
  }
  return out;
}

export function cleanCourseAgenda(value: unknown): CourseAgenda | null {
  if (!value || typeof value !== 'object') return null;
  const agenda = value as Record<string, unknown>;
  if (!isDriveFileId(agenda.fileId)) return null;
  const title =
    cleanCourseText(agenda.title, COURSE_MAX_AGENDA_TITLE_LENGTH) || 'Agenda';
  const aspect = cleanAgendaAspect(agenda.aspect);
  return aspect === null
    ? { fileId: agenda.fileId, title }
    : { fileId: agenda.fileId, title, aspect };
}

export function cleanAgendaAspect(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < COURSE_MIN_AGENDA_ASPECT || value > COURSE_MAX_AGENDA_ASPECT)
    return null;
  return Math.round(value * 10000) / 10000;
}
