import type { MiniAppSession } from '@/types';

export function normalizeMiniAppSession(
  sessionId: string,
  data: Partial<MiniAppSession>
): MiniAppSession {
  const {
    id: _discardedId,
    appId,
    appTitle: rawAppTitle,
    appHtml,
    teacherUid,
    assignmentName: rawAssignmentName,
    status,
    createdAt: rawCreatedAt,
    endedAt,
    classIds: rawClassIds,
    rosterIds: rawRosterIds,
    submissionsEnabled,
    mode,
    ...restData
  } = data;

  const appTitle = rawAppTitle ?? 'Mini App';
  const createdAt = rawCreatedAt ?? Date.now();

  const classIds = Array.isArray(rawClassIds)
    ? rawClassIds.filter(
        (c): c is string => typeof c === 'string' && c.length > 0
      )
    : [];

  const rosterIds = Array.isArray(rawRosterIds)
    ? rawRosterIds.filter(
        (r): r is string => typeof r === 'string' && r.length > 0
      )
    : [];

  return {
    ...restData,
    id: sessionId,
    appId: appId ?? '',
    appTitle,
    appHtml: appHtml ?? '',
    teacherUid: teacherUid ?? '',
    assignmentName:
      rawAssignmentName && rawAssignmentName.trim().length > 0
        ? rawAssignmentName
        : `${appTitle} — ${new Date(createdAt).toLocaleString()}`,
    status: status === 'ended' ? 'ended' : 'active',
    createdAt,
    ...(typeof endedAt === 'number' ? { endedAt } : {}),
    ...(classIds.length > 0 ? { classIds } : {}),
    ...(rosterIds.length > 0 ? { rosterIds } : {}),
    ...(submissionsEnabled === true ? { submissionsEnabled: true } : {}),
    ...(mode === 'view-only' || mode === 'submissions' ? { mode } : {}),
  };
}
