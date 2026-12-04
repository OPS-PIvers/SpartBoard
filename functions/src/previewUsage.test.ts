import { describe, expect, it } from 'vitest';
import {
  countable,
  parseUsageReport,
  summarizeUsage,
  teacherKey,
} from './previewUsage';

describe('parseUsageReport', () => {
  it('keeps only preview-shaped ids, without repeats', () => {
    expect(
      parseUsageReport({
        reach: ['smart-poll', 'smart-poll', 'Bad Id', 3, '../x'],
        used: ['quiz-x'],
      })
    ).toEqual({ reach: ['smart-poll', 'quiz-x'], used: ['quiz-x'] });
  });

  it('treats a missing or odd body as empty', () => {
    expect(parseUsageReport(null)).toEqual({ reach: [], used: [] });
    expect(parseUsageReport({ reach: 'smart-poll' })).toEqual({
      reach: [],
      used: [],
    });
  });

  it('caps the list', () => {
    const many = Array.from({ length: 400 }, (_, i) => `f-${i}`);
    expect(parseUsageReport({ reach: many }).reach).toHaveLength(150);
  });
});

describe('teacherKey', () => {
  it('is stable and holds no email', () => {
    const k = teacherKey('a@b.org');
    expect(k).toBe(teacherKey('a@b.org'));
    expect(k).toMatch(/^[0-9a-f]{16}$/);
    expect(k).not.toContain('a@b');
  });
});

describe('countable', () => {
  it('counts only saved, enabled previews', () => {
    expect(countable(undefined)).toBe(false);
    expect(countable({ enabled: false })).toBe(false);
    expect(countable({ enabled: true, graduated: true })).toBe(false);
    expect(countable({ enabled: true })).toBe(true);
  });
});

describe('summarizeUsage', () => {
  it('counts each teacher once across the week', () => {
    expect(
      summarizeUsage([
        { featureId: 'a', reach: { t1: true, t2: true }, used: { t1: true } },
        { featureId: 'a', reach: { t1: true, t3: true } },
        { featureId: 'b', reach: { t1: true } },
        { reach: { t9: true } },
      ])
    ).toEqual({ a: { reach: 3, used: 1 }, b: { reach: 1, used: 0 } });
  });
});
