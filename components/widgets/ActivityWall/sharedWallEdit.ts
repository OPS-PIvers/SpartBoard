import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import type { ActivityWallLibraryEntry } from '@/types';
import { overridingWallModes } from '@/utils/activityWallNormalize';

const EDITABLE_KEYS = [
  'title',
  'prompt',
  'moderationEnabled',
  'layout',
  'sections',
  'tableRows',
  'tableCols',
  'timePeriods',
  'timelineGroups',
  'timelineDatesHidden',
  'mapCenter',
  'allowedTypes',
  'appearance',
  'allowGuests',
  'showNames',
  'maxPostsPerStudent',
  'allowStudentEdit',
  'allowStudentDelete',
  'acceptingResponses',
  'studentsCanSeePosts',
  'allowLikes',
  'allowComments',
  'allowCommentResponses',
] as const satisfies readonly (keyof ActivityWallLibraryEntry)[];

export interface SharedWallEditRequest {
  shareId: string;
  ownerUid: string;
  activityId: string;
  changes: Partial<ActivityWallLibraryEntry>;
  myClassIds?: string[];
}

const classIdsOf = (entry: ActivityWallLibraryEntry): string[] =>
  entry.classIds?.length
    ? entry.classIds
    : entry.classId
      ? [entry.classId]
      : [];

export interface SharedWallClassLock {
  locked: string[];
  canAdd: boolean;
}

export function sharedWallClassLock(
  entry: ActivityWallLibraryEntry,
  uid: string
): SharedWallClassLock {
  const mine = entry.memberClassIds?.[uid] ?? [];
  const all = classIdsOf(entry);
  return {
    locked: all.filter((id) => !mine.includes(id)),
    canAdd: all.length > 0,
  };
}

export function diffSharedWallEdit(
  before: ActivityWallLibraryEntry,
  after: ActivityWallLibraryEntry,
  uid: string
): Pick<SharedWallEditRequest, 'changes' | 'myClassIds'> {
  const changes: Record<string, unknown> = {};
  for (const key of EDITABLE_KEYS) {
    const next = after[key];
    if (next === undefined) continue;
    if (JSON.stringify(next) !== JSON.stringify(before[key]))
      changes[key] = next;
  }
  const old = overridingWallModes(before);
  if (old.mode && !after.mode) changes.layout = after.layout;
  if (old.identificationMode && !after.identificationMode)
    changes.showNames = after.showNames ?? false;
  const { locked } = sharedWallClassLock(before, uid);
  const mine = before.memberClassIds?.[uid] ?? [];
  const nextMine = classIdsOf(after).filter((id) => !locked.includes(id));
  const sameClasses =
    nextMine.length === mine.length &&
    nextMine.every((id) => mine.includes(id));
  return {
    changes,
    ...(sameClasses ? {} : { myClassIds: nextMine }),
  };
}

export async function saveSharedActivityWall(
  request: SharedWallEditRequest
): Promise<void> {
  await httpsCallable(functions, 'saveSharedActivityWallV1')(request);
}
