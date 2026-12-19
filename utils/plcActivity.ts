import { logError } from '@/utils/logError';
import { callPlcTeamItems } from '@/utils/plcTeamItemsClient';
import { tsToMillis } from '@/utils/plc';
import type { PlcActivityEvent, PlcActivityType } from '@/types';

export const MENTION_ACTIVITY_TARGET_TYPE = 'comment:mention';

export const COMMENT_ACTIVITY_TARGET_TYPE = 'comment';

export function isForeignMentionEvent(
  event: PlcActivityEvent,
  uid: string | null
): boolean {
  return (
    event.targetType === MENTION_ACTIVITY_TARGET_TYPE && event.targetId !== uid
  );
}

const ACTIVITY_TYPES: ReadonlySet<PlcActivityType> = new Set<PlcActivityType>([
  'member_joined',
  'member_left',
  'role_changed',
  'assessment_created',
  'assessment_shared',
  'assessment_results_ready',
  'meeting_held',
  'note_created',
  'comment_added',
  'item_deleted',
  'item_restored',
  'paper_printed',
]);

function isActivityType(value: unknown): value is PlcActivityType {
  return (
    typeof value === 'string' && ACTIVITY_TYPES.has(value as PlcActivityType)
  );
}

export function parseActivity(
  id: string,
  data: Record<string, unknown>
): PlcActivityEvent | null {
  if (
    !isActivityType(data.type) ||
    typeof data.actorUid !== 'string' ||
    typeof data.actorName !== 'string'
  ) {
    return null;
  }
  const event: PlcActivityEvent = {
    id,
    type: data.type,
    actorUid: data.actorUid,
    actorName: data.actorName,
    createdAt: tsToMillis(data.createdAt),
  };
  if (typeof data.targetType === 'string') event.targetType = data.targetType;
  if (typeof data.targetId === 'string') event.targetId = data.targetId;
  if (typeof data.targetTitle === 'string') {
    event.targetTitle = data.targetTitle;
  }
  return event;
}

export function deriveUnreadCount(
  activity: readonly PlcActivityEvent[],
  lastSeenAt: number | null,
  selfUid: string | null = null
): number {
  let count = 0;
  for (const event of activity) {
    if (isForeignMentionEvent(event, selfUid)) continue;
    if (lastSeenAt == null || event.createdAt > lastSeenAt) count += 1;
  }
  return count;
}

export interface PlcActivityEventInput {
  type: PlcActivityType;
  actorUid: string;
  actorName: string;
  targetType?: string;
  targetId?: string;
  targetTitle?: string;
}

const MAX_ACTIVITY_TITLE = 200;

export async function writePlcActivityEvent(
  plcId: string,
  event: PlcActivityEventInput
): Promise<void> {
  try {
    await callPlcTeamItems({
      action: 'logActivity',
      plcId,
      event: {
        type: event.type,
        actorUid: event.actorUid,
        actorName: event.actorName,
        ...(event.targetType !== undefined
          ? { targetType: event.targetType }
          : {}),
        ...(event.targetId !== undefined ? { targetId: event.targetId } : {}),
        ...(event.targetTitle !== undefined
          ? {
              targetTitle: [...event.targetTitle]
                .slice(0, MAX_ACTIVITY_TITLE)
                .join(''),
            }
          : {}),
      },
    });
  } catch (err) {
    logError('writePlcActivityEvent', err, { plcId, type: event.type });
  }
}
