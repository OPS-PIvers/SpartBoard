import { describe, it, expect } from 'vitest';
import {
  normalizeAnalyticsResponse,
  type ClaudeUsage,
  type RawAnalyticsData,
} from './AnalyticsManager';

const claude: ClaudeUsage = {
  windowDays: 30,
  connected: 2,
  makers: 1,
  changes: 5,
  byItemType: { quiz: 5 },
  byAction: { create: 3, update: 2, restore: 0 },
  days: [{ date: '2026-12-04', changes: 5, users: 1 }],
  users: [],
};

describe('normalizeAnalyticsResponse', () => {
  it('keeps the Claude section from the server response', () => {
    const raw: RawAnalyticsData = {
      claude,
      meta: { computedAt: 1, nextRecomputeAt: 2, computeDurationMs: 3 },
    };
    expect(normalizeAnalyticsResponse(raw).claude).toEqual(claude);
  });

  it('keeps every top-level section the server sends', () => {
    const raw = {
      users: {},
      widgets: {},
      dashboards: { total: 0, avgWidgetsPerDashboard: 0 },
      api: {},
      students: {},
      history: {},
      claude,
      meta: { computedAt: 1 },
    } as unknown as RawAnalyticsData;
    const out: Record<string, unknown> = { ...normalizeAnalyticsResponse(raw) };
    for (const key of Object.keys(raw)) {
      expect(out, key).toHaveProperty(key);
      expect(out[key], key).toBeDefined();
    }
  });
});
