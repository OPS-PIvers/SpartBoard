/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/require-await -- in-memory Firestore doubles. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./firebaseAdmin', () => ({
  firestore: { FieldValue: { increment: (n: number) => ({ inc: n }) } },
}));

import {
  UNATTRIBUTED_ORG,
  aiCostMicros,
  recordDistrictUsage,
  ttsCostMicros,
  usageIncrements,
} from './districtUsage';
import { clearDistrictScopeCache } from './districtScope';

const sets: { path: string; data: any }[] = [];
const db = {
  collection: (c: string) => ({
    doc: (id: string) => ({
      collection: (sub: string) => ({
        doc: (day: string) => ({
          set: async (data: any) => {
            sets.push({ path: `${c}/${id}/${sub}/${day}`, data });
          },
        }),
      }),
    }),
  }),
  collectionGroup: () => {
    const q: any = { where: () => q, get: async () => ({ docs: [] }) };
    return q;
  },
} as any;

beforeEach(() => {
  sets.length = 0;
  clearDistrictScopeCache();
});

describe('district usage ledger', () => {
  it('prices tokens in millionths of a dollar at list price', () => {
    expect(aiCostMicros('claude-sonnet-5-5', 1000, 500)).toBe(7000);
    expect(aiCostMicros('gemini-3.8-flash', 1_000_000, 0)).toBe(750_000);
    expect(aiCostMicros('unknown-model', 10, 10)).toBeNull();
    expect(ttsCostMicros('en-US-Chirp3-HD-Aoede', 1000)).toBe(30_000);
    expect(ttsCostMicros('en-US-Neural2-F', 1000)).toBe(16_000);
    expect(ttsCostMicros('en-US-Standard-C', 1000)).toBe(4000);
  });

  it('keeps tokens for an unpriced model so a statement can price it later', () => {
    const inc = (n: number) => n;
    const out = usageIncrements(
      {
        kind: 'ai',
        integration: 'quiz',
        model: 'gemini-4-neon',
        inputTokens: 12,
        outputTokens: 3,
        failed: false,
      },
      inc
    ) as any;
    expect(out.ai['quiz__gemini-4-neon']).toMatchObject({
      inputTokens: 12,
      outputTokens: 3,
      costMicros: 0,
      unpricedCalls: 1,
    });
  });

  it("books an Orono call to Orono's day doc", async () => {
    await recordDistrictUsage(
      db,
      { email: 't@orono.k12.mn.us' },
      { kind: 'tts', voice: 'en-US-Neural2-F', chars: 100 },
      Date.UTC(2026, 11, 11, 15)
    );
    expect(sets[0].path).toBe('district_usage/orono/days/2026-12-11__tts');
    expect(sets[0].data).toMatchObject({
      orgId: 'orono',
      totalCostMicros: { inc: 1600 },
    });
  });

  it('books a call with no district as unattributed, so totals still match the bill', async () => {
    await recordDistrictUsage(
      db,
      {},
      {
        kind: 'ai',
        integration: 'quiz',
        model: 'claude-haiku-5-5',
        inputTokens: 1,
        outputTokens: 1,
        failed: true,
      }
    );
    expect(sets[0].path).toContain(`district_usage/${UNATTRIBUTED_ORG}/`);
  });

  it('never throws when the write fails', async () => {
    const broken = {
      collection: () => {
        throw new Error('down');
      },
    } as any;
    await expect(
      recordDistrictUsage(
        broken,
        { email: 't@orono.k12.mn.us' },
        { kind: 'tts', voice: 'x', chars: 1 }
      )
    ).resolves.toBeUndefined();
  });
});
