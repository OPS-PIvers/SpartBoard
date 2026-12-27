import { finiteOrNull, stringsIn } from './guards';

export function sessionClassIds(session: Record<string, unknown>): string[] {
  const ids = stringsIn(session.classIds);
  if (typeof session.classId === 'string' && !ids.includes(session.classId))
    ids.push(session.classId);
  return ids;
}

export const windowField = (
  pointer: Record<string, unknown>,
  session: Record<string, unknown>,
  field: 'openAt' | 'closeAt' | 'dueAt'
): number | null =>
  finiteOrNull(pointer[field]) ?? finiteOrNull(session[field]);
