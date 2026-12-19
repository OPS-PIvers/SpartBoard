import type { QuizResponse } from '@/types';
import {
  formatStudentName,
  type StudentName,
} from '@/hooks/useAssignmentPseudonyms';
import { resolvePinName } from './quizScoreboard';
import { staffResultsLabel } from '@/utils/staffAudience';
import { lastFirstName } from '@/utils/assignmentExportShared';

export const UNKNOWN_STUDENT_LABEL = 'Student';

export function resolveResponseDisplayName(
  response: QuizResponse,
  pinToName: Record<string, string>,
  byStudentUid: Map<string, StudentName> | undefined
): string {
  const staffName = staffResultsLabel(response);
  if (staffName) return staffName;
  const ssoName = byStudentUid
    ? formatStudentName(byStudentUid.get(response.studentUid))
    : '';
  if (ssoName) return ssoName;

  if (response.pin) {
    const rosterName = resolvePinName(
      pinToName,
      response.classPeriod,
      response.pin,
      response.joinedAt
    );
    if (rosterName) return rosterName;
    return `PIN ${response.pin}`;
  }

  return UNKNOWN_STUDENT_LABEL;
}

export function resolveResponseExportName(
  response: QuizResponse,
  exportPinToName: Record<string, string>,
  byStudentUid: Map<string, StudentName> | undefined
): string {
  const staffName = staffResultsLabel(response);
  if (staffName) return staffName;
  const ssoName = lastFirstName(byStudentUid?.get(response.studentUid));
  if (ssoName) return ssoName;
  return resolveResponseDisplayName(response, exportPinToName, undefined);
}

export function hasPinIdentity(response: QuizResponse): boolean {
  return typeof response.pin === 'string' && response.pin.length > 0;
}

export function findDuplicateResponseIds(
  responses: QuizResponse[],
  pinToName: Record<string, string>,
  byStudentUid: Map<string, StudentName> | undefined
): Set<string> {
  const idsByName = new Map<string, Set<string>>();
  for (const r of responses) {
    const name = resolveResponseDisplayName(r, pinToName, byStudentUid);
    if (name === UNKNOWN_STUDENT_LABEL) continue;
    if (r.pin && name === `PIN ${r.pin}`) continue;
    const ids = idsByName.get(name) ?? new Set<string>();
    ids.add(responseDuplicateKey(r));
    idsByName.set(name, ids);
  }
  const duplicates = new Set<string>();
  for (const ids of idsByName.values()) {
    if (ids.size > 1) ids.forEach((id) => duplicates.add(id));
  }
  return duplicates;
}

export function responseDuplicateKey(response: QuizResponse): string {
  return response._responseKey ?? responseTeamId(response);
}

export function responseTeamId(response: QuizResponse): string {
  if (response.pin) return `pin-${response.pin}`;
  return `uid-${response.studentUid}`;
}

function stableHash(value: string): number {
  let hash = 5381;
  for (let i = 0; i < value.length; i++) {
    hash = ((hash << 5) + hash + value.charCodeAt(i)) | 0;
  }
  return hash >>> 0;
}

export function responseColorIndex(
  response: QuizResponse,
  paletteLength: number
): number {
  if (paletteLength <= 0) return 0;
  const mod = (n: number) =>
    ((n % paletteLength) + paletteLength) % paletteLength;
  if (response.pin) {
    const numeric = parseInt(response.pin, 10);
    if (Number.isFinite(numeric)) return mod(numeric);
    return stableHash(response.pin) % paletteLength;
  }
  return stableHash(response.studentUid) % paletteLength;
}
