import type { AgendaConfig, ClassRoster } from '@/types';
import { isDriveFileId, type Course } from '@/functions/src/shared/course';
import { courseGroups } from '@/utils/course/courseGroups';

export type AgendaRoster = Pick<ClassRoster, 'id' | 'name'>;

export interface AgendaChoice {
  key: string;
  label: string;
  course: Course | null;
  rosters: AgendaRoster[];
}

export const DECK_CHECK_MIN_GAP_MS = 5 * 60_000;

export function agendaChoices(
  courses: readonly Course[],
  rosters: readonly AgendaRoster[]
): AgendaChoice[] {
  return courseGroups(courses, rosters).map((g) => ({
    key: g.course ? `course:${g.course.id}` : `roster:${g.rosters[0].id}`,
    label: g.course?.name ?? g.rosters[0].name,
    course: g.course,
    rosters: g.rosters,
  }));
}

export function resolveAgendaChoice(
  config: AgendaConfig,
  choices: readonly AgendaChoice[]
): AgendaChoice | null {
  if (config.courseId) {
    const byId = choices.find((c) => c.course?.id === config.courseId);
    if (byId) return byId;
  }
  if (config.rosterId) {
    const byRoster = choices.find((c) =>
      c.rosters.some((r) => r.id === config.rosterId)
    );
    if (byRoster) return byRoster;
  }
  return null;
}

export function hasAgendaPick(config: AgendaConfig): boolean {
  return !!config.courseId || !!config.rosterId;
}

export function pickPatch(choice: AgendaChoice): AgendaConfig {
  return { courseId: choice.course?.id, rosterId: choice.rosters[0]?.id };
}

export function agendaEmbedUrl(fileId: string): string | null {
  if (!isDriveFileId(fileId)) return null;
  return `https://docs.google.com/presentation/d/${fileId}/embed?start=false&loop=false&rm=minimal`;
}

export function agendaOpenUrl(fileId: string): string | null {
  if (!isDriveFileId(fileId)) return null;
  return `https://docs.google.com/presentation/d/${fileId}/edit`;
}

export function shouldCheckDeck(course: Course | null, now: number): boolean {
  if (!course?.agenda) return false;
  const last = course.deckCheck?.checkedAt;
  return typeof last !== 'number' || now - last >= DECK_CHECK_MIN_GAP_MS;
}

export function deckBlocksStudents(course: Course | null): boolean {
  return !!course?.agenda && course.deckCheck?.sharing === 'private';
}
