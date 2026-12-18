import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import {
  COMMENT_ACTIVITY_TARGET_TYPE,
  MENTION_ACTIVITY_TARGET_TYPE,
  deriveUnreadCount,
  isForeignMentionEvent,
  parseActivity,
  writePlcActivityEvent,
  type PlcActivityEventInput,
} from '@/utils/plcActivity';
import { logError } from '@/utils/logError';
import { callPlcTeamItems } from '@/utils/plcTeamItemsClient';
import type { PlcActivityEvent } from '@/types';

vi.mock('@/utils/plcTeamItemsClient', () => ({
  callPlcTeamItems: vi.fn(),
}));

vi.mock('@/utils/logError', () => ({
  logError: vi.fn(),
}));

const mockCall = callPlcTeamItems as unknown as Mock;
const mockLogError = logError as unknown as Mock;

function makeEvent(
  overrides: Partial<PlcActivityEvent> = {}
): PlcActivityEvent {
  return {
    id: 'e1',
    type: 'note_created',
    actorUid: 'u1',
    actorName: 'Alice',
    createdAt: 1000,
    ...overrides,
  };
}

describe('plcActivity', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockCall.mockResolvedValue({ id: 'generated-doc-id' });
  });

  describe('target-type constants', () => {
    it('pins the mention and general comment sentinels', () => {
      expect(MENTION_ACTIVITY_TARGET_TYPE).toBe('comment:mention');
      expect(COMMENT_ACTIVITY_TARGET_TYPE).toBe('comment');
    });
  });

  describe('isForeignMentionEvent', () => {
    it('is true for a mention addressed to another member', () => {
      const event = makeEvent({
        type: 'comment_added',
        targetType: MENTION_ACTIVITY_TARGET_TYPE,
        targetId: 'other-uid',
      });
      expect(isForeignMentionEvent(event, 'me')).toBe(true);
    });

    it('is false for a mention addressed to the viewer themselves', () => {
      const event = makeEvent({
        type: 'comment_added',
        targetType: MENTION_ACTIVITY_TARGET_TYPE,
        targetId: 'me',
      });
      expect(isForeignMentionEvent(event, 'me')).toBe(false);
    });

    it('is false for a general comment event even when the target differs', () => {
      const event = makeEvent({
        type: 'comment_added',
        targetType: COMMENT_ACTIVITY_TARGET_TYPE,
        targetId: 'some-comment-id',
      });
      expect(isForeignMentionEvent(event, 'me')).toBe(false);
    });

    it('is false for an event with no targetType', () => {
      const event = makeEvent({ type: 'note_created' });
      expect(isForeignMentionEvent(event, 'me')).toBe(false);
    });

    it('treats every mention as foreign when signed out (uid null)', () => {
      const event = makeEvent({
        type: 'comment_added',
        targetType: MENTION_ACTIVITY_TARGET_TYPE,
        targetId: 'anyone',
      });
      expect(isForeignMentionEvent(event, null)).toBe(true);
    });

    it('treats a mention with no targetId as foreign (strict-inequality edge)', () => {
      const event = makeEvent({
        type: 'comment_added',
        targetType: MENTION_ACTIVITY_TARGET_TYPE,
      });
      expect(event).not.toHaveProperty('targetId');
      expect(isForeignMentionEvent(event, 'me')).toBe(true);
      expect(isForeignMentionEvent(event, null)).toBe(true);
    });
  });

  describe('parseActivity', () => {
    it('parses a full doc, using the passed id as authoritative', () => {
      const event = parseActivity('doc-42', {
        id: 'ignored-body-id',
        type: 'assessment_shared',
        actorUid: 'u9',
        actorName: 'Bob',
        createdAt: { toMillis: () => 55_000 },
        targetType: 'assessment',
        targetId: 'a1',
        targetTitle: 'Unit 3 CFA',
      });

      expect(event).toEqual({
        id: 'doc-42',
        type: 'assessment_shared',
        actorUid: 'u9',
        actorName: 'Bob',
        createdAt: 55_000,
        targetType: 'assessment',
        targetId: 'a1',
        targetTitle: 'Unit 3 CFA',
      });
    });

    it('parses a minimal doc without optional target fields', () => {
      const event = parseActivity('doc-1', {
        type: 'member_joined',
        actorUid: 'u1',
        actorName: 'Alice',
        createdAt: 1234,
      });

      expect(event).toEqual({
        id: 'doc-1',
        type: 'member_joined',
        actorUid: 'u1',
        actorName: 'Alice',
        createdAt: 1234,
      });
      expect(event).not.toHaveProperty('targetType');
      expect(event).not.toHaveProperty('targetId');
      expect(event).not.toHaveProperty('targetTitle');
    });

    it('returns null when type is outside the activity-type union', () => {
      expect(
        parseActivity('doc-1', {
          type: 'bogus_event',
          actorUid: 'u1',
          actorName: 'Alice',
          createdAt: 1,
        })
      ).toBeNull();
    });

    it('returns null when type is missing', () => {
      expect(
        parseActivity('doc-1', {
          actorUid: 'u1',
          actorName: 'Alice',
          createdAt: 1,
        })
      ).toBeNull();
    });

    it('returns null when actorUid is not a string', () => {
      expect(
        parseActivity('doc-1', {
          type: 'note_created',
          actorUid: 42,
          actorName: 'Alice',
          createdAt: 1,
        })
      ).toBeNull();
    });

    it('returns null when actorName is not a string', () => {
      expect(
        parseActivity('doc-1', {
          type: 'note_created',
          actorUid: 'u1',
          actorName: null,
          createdAt: 1,
        })
      ).toBeNull();
    });

    it('resolves createdAt from a Timestamp, a plain number, and a missing value', () => {
      const fromTs = parseActivity('a', {
        type: 'note_created',
        actorUid: 'u1',
        actorName: 'A',
        createdAt: { toMillis: () => 9000 },
      });
      const fromNumber = parseActivity('b', {
        type: 'note_created',
        actorUid: 'u1',
        actorName: 'A',
        createdAt: 4321,
      });
      const fromMissing = parseActivity('c', {
        type: 'note_created',
        actorUid: 'u1',
        actorName: 'A',
      });

      expect(fromTs?.createdAt).toBe(9000);
      expect(fromNumber?.createdAt).toBe(4321);
      expect(fromMissing?.createdAt).toBe(0);
    });

    it('drops optional target fields that are not strings', () => {
      const event = parseActivity('doc-1', {
        type: 'comment_added',
        actorUid: 'u1',
        actorName: 'Alice',
        createdAt: 1,
        targetType: 123,
        targetId: { nested: true },
        targetTitle: null,
      });

      expect(event).not.toBeNull();
      expect(event).not.toHaveProperty('targetType');
      expect(event).not.toHaveProperty('targetId');
      expect(event).not.toHaveProperty('targetTitle');
    });
  });

  describe('deriveUnreadCount', () => {
    it('counts every non-foreign-mention event when there is no cursor', () => {
      const activity = [
        makeEvent({ id: 'a', createdAt: 0 }),
        makeEvent({ id: 'b', createdAt: 5 }),
        makeEvent({ id: 'c', createdAt: 100 }),
      ];
      expect(deriveUnreadCount(activity, null)).toBe(3);
    });

    it('counts only events strictly after the cursor', () => {
      const activity = [
        makeEvent({ id: 'a', createdAt: 10 }),
        makeEvent({ id: 'b', createdAt: 20 }),
        makeEvent({ id: 'c', createdAt: 30 }),
      ];
      expect(deriveUnreadCount(activity, 20)).toBe(1);
    });

    it('does not count a pending (createdAt 0) event against a numeric cursor', () => {
      const activity = [makeEvent({ id: 'a', createdAt: 0 })];
      expect(deriveUnreadCount(activity, 0)).toBe(0);
    });

    it('excludes foreign mention events but keeps the general comment', () => {
      const activity = [
        makeEvent({
          id: 'general',
          type: 'comment_added',
          targetType: COMMENT_ACTIVITY_TARGET_TYPE,
          createdAt: 100,
        }),
        makeEvent({
          id: 'mention-other',
          type: 'comment_added',
          targetType: MENTION_ACTIVITY_TARGET_TYPE,
          targetId: 'someone-else',
          createdAt: 100,
        }),
      ];
      expect(deriveUnreadCount(activity, null, 'me')).toBe(1);
    });

    it('counts a mention addressed to the viewer', () => {
      const activity = [
        makeEvent({
          id: 'mention-me',
          type: 'comment_added',
          targetType: MENTION_ACTIVITY_TARGET_TYPE,
          targetId: 'me',
          createdAt: 100,
        }),
      ];
      expect(deriveUnreadCount(activity, null, 'me')).toBe(1);
    });

    it('treats mention events as foreign when selfUid defaults to null', () => {
      const activity = [
        makeEvent({
          id: 'mention',
          type: 'comment_added',
          targetType: MENTION_ACTIVITY_TARGET_TYPE,
          targetId: 'someone',
          createdAt: 100,
        }),
      ];
      expect(deriveUnreadCount(activity, null)).toBe(0);
    });

    it('returns 0 for an empty activity list', () => {
      expect(deriveUnreadCount([], null)).toBe(0);
      expect(deriveUnreadCount([], 500)).toBe(0);
    });
  });

  describe('writePlcActivityEvent', () => {
    const baseInput: PlcActivityEventInput = {
      type: 'note_created',
      actorUid: 'u1',
      actorName: 'Alice',
    };

    it('sends a minimal event to plcTeamItemsV1 for that PLC', async () => {
      await writePlcActivityEvent('plc-1', baseInput);

      expect(mockCall).toHaveBeenCalledTimes(1);
      expect(mockCall).toHaveBeenCalledWith({
        action: 'logActivity',
        plcId: 'plc-1',
        event: { type: 'note_created', actorUid: 'u1', actorName: 'Alice' },
      });
      const { event } = mockCall.mock.calls[0][0] as {
        event: Record<string, unknown>;
      };
      expect(event).not.toHaveProperty('targetType');
      expect(event).not.toHaveProperty('targetId');
      expect(event).not.toHaveProperty('targetTitle');
    });

    it('includes optional target fields when provided', async () => {
      await writePlcActivityEvent('plc-2', {
        ...baseInput,
        type: 'comment_added',
        targetType: 'comment',
        targetId: 'c-9',
        targetTitle: 'Great point',
      });

      expect(mockCall).toHaveBeenCalledWith({
        action: 'logActivity',
        plcId: 'plc-2',
        event: {
          type: 'comment_added',
          actorUid: 'u1',
          actorName: 'Alice',
          targetType: 'comment',
          targetId: 'c-9',
          targetTitle: 'Great point',
        },
      });
    });

    it('carries through only the target fields that are present', async () => {
      await writePlcActivityEvent('plc-3', {
        ...baseInput,
        targetType: 'note',
      });

      const req = mockCall.mock.calls[0][0] as {
        plcId: string;
        event: Record<string, unknown>;
      };
      expect(req.plcId).toBe('plc-3');
      expect(req.event).toEqual({ ...baseInput, targetType: 'note' });
    });

    it('resolves to undefined and does not call logError on a successful write', async () => {
      await expect(
        writePlcActivityEvent('plc-1', baseInput)
      ).resolves.toBeUndefined();
      expect(mockLogError).not.toHaveBeenCalled();
    });

    it('swallows a write failure: resolves without throwing and logs the error', async () => {
      const failure = new Error('permission-denied');
      mockCall.mockRejectedValueOnce(failure);

      await expect(
        writePlcActivityEvent('plc-1', baseInput)
      ).resolves.toBeUndefined();

      expect(mockLogError).toHaveBeenCalledTimes(1);
      expect(mockLogError).toHaveBeenCalledWith(
        'writePlcActivityEvent',
        failure,
        {
          plcId: 'plc-1',
          type: 'note_created',
        }
      );
    });
  });
});
