import { describe, expect, it } from 'vitest';
import type { AdminAnalyticsPayload } from './adminAnalyticsCompute';
import { joinPayload, splitPayload } from './adminAnalyticsSnapshot';

const payload = {
  users: {
    userList: [
      { email: 'a@x.org', buildings: [], grades: ['3'], subjects: ['Math'] },
      { email: 'b@x.org', buildings: [] },
    ],
  },
  widgets: {
    totalInstances: { clock: 2 },
    trend: { dates: ['2026-12-30'], monthly: { clock: [4] } },
  },
  buildingTrend: { weeks: ['2026-12-30'], active: { high: [3] } },
} as unknown as AdminAnalyticsPayload;

describe('analytics snapshot split', () => {
  it('keeps the series and teacher tags out of the main doc and joins them back', () => {
    const { main, trends } = splitPayload(payload);
    expect(main.widgets).toEqual({ totalInstances: { clock: 2 } });
    expect(main.users.userList[0]).toEqual({ email: 'a@x.org', buildings: [] });
    expect(main).not.toHaveProperty('buildingTrend');
    expect(joinPayload(main, trends)).toEqual(payload);
  });
});
