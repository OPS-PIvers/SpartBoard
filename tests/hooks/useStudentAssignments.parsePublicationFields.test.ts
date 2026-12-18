import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { parsePublicationFields } from '@/hooks/useStudentAssignments';

describe('parsePublicationFields', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const warnSpy = () => vi.mocked(console.warn);

  it("returns 'graded' when scoreVisibility is non-'none' AND scorePublishedAt is a number", () => {
    expect(
      parsePublicationFields('quiz', {
        scoreVisibility: 'score-only',
        scorePublishedAt: 1234567890,
      })
    ).toBe('graded');
    expect(
      parsePublicationFields('guided-learning', {
        scoreVisibility: 'score-responses-and-answers',
        scorePublishedAt: 1,
      })
    ).toBe('graded');
  });

  it("returns 'not-graded' when scoreVisibility is 'none' regardless of timestamp", () => {
    expect(
      parsePublicationFields('quiz', {
        scoreVisibility: 'none',
        scorePublishedAt: 1234,
      })
    ).toBe('not-graded');
  });

  it("returns 'not-graded' when scorePublishedAt is missing even if visibility is set", () => {
    expect(
      parsePublicationFields('quiz', {
        scoreVisibility: 'score-only',
      })
    ).toBe('not-graded');
  });

  it("returns 'not-graded' and console.warns when fields have the wrong type", () => {
    expect(
      parsePublicationFields('quiz', {
        scoreVisibility: 42, // wrong type
        scorePublishedAt: 'not-a-number', // wrong type
      })
    ).toBe('not-graded');
    expect(warnSpy()).toHaveBeenCalledTimes(1);
    expect(warnSpy().mock.calls[0][0]).toMatch(/malformed quiz/);
  });

  it("returns 'not-graded' for null / non-object data without crashing the row", () => {
    expect(
      parsePublicationFields(
        'quiz',
        null as unknown as Parameters<typeof parsePublicationFields>[1]
      )
    ).toBe('not-graded');
    expect(
      parsePublicationFields(
        'quiz',
        undefined as unknown as Parameters<typeof parsePublicationFields>[1]
      )
    ).toBe('not-graded');
  });

  it('only warns once per (kind, visibility-type, publishedAt-type) signature', () => {
    const bad = {
      scoreVisibility: 99,
      scorePublishedAt: 'string',
    };
    parsePublicationFields('guided-learning', bad);
    parsePublicationFields('guided-learning', bad);
    parsePublicationFields('guided-learning', bad);
    expect(warnSpy()).toHaveBeenCalledTimes(1);
  });
});
