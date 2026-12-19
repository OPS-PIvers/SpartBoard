import { describe, expect, it } from 'vitest';
import type { PeriodAccess, QuizAssignment } from '@/types';
import {
  deriveAssignedStatus,
  quizAssignedInput,
} from '@/utils/assignedStatus';
import type { EpochWindow } from '@/utils/periodPlan';
import { bellCard, bellCardText, type BellSource } from './bellReminder';

const NOW = new Date(2026, 10, 18, 11, 0).getTime();
const HOUR = 3_600_000;
const row = (
  label: string,
  over: Partial<PeriodAccess> = {}
): PeriodAccess => ({
  state: 'open',
  openAt: null,
  closeAt: null,
  bellPeriodId: null,
  verified: true,
  label,
  ...over,
});
const source = (
  id: string,
  title: string,
  periodAccess: Record<string, PeriodAccess>,
  bells: Record<string, EpochWindow> = {},
  over: Partial<QuizAssignment> = {}
): BellSource => {
  const a: QuizAssignment = {
    id,
    quizId: 'q',
    quizTitle: title,
    quizDriveFileId: 'f',
    teacherUid: 't',
    code: 'C',
    status: 'active',
    createdAt: NOW - 30 * HOUR,
    updatedAt: NOW,
    sessionMode: 'student',
    sessionOptions: {},
    periodAccess,
    ...over,
  };
  return {
    key: `quiz:${id}`,
    kind: 'quiz',
    id,
    title,
    canMakeUp: true,
    status: deriveAssignedStatus(
      quizAssignedInput(a, {
        responses: null,
        needsGrading: null,
        bellFor: (access) => bells[access.rosterId ?? ''] ?? null,
      }),
      NOW
    ),
  };
};
const must = <T>(v: T | null): T => {
  if (v == null) throw new Error('expected a card');
  return v;
};
const rang = { openAt: NOW - 2 * HOUR, closeAt: NOW - HOUR };

describe('bellCard', () => {
  it('lists every assignment still open for the class whose bell rang (B1)', () => {
    const sources = [
      source(
        'a',
        'Cells Quiz',
        {
          P2: row('Period 2', { rosterId: 'r2', openedAt: NOW - 90 * 60_000 }),
        },
        { r2: rang }
      ),
      source(
        'b',
        'Vocab',
        {
          P2: row('Period 2', { rosterId: 'r2', openedAt: NOW - 90 * 60_000 }),
        },
        { r2: rang }
      ),
    ];
    const card = bellCard(sources, NOW, new Set());
    expect(card?.kind).toBe('bell');
    expect(card?.entries.map((e) => e.title)).toEqual(['Cells Quiz', 'Vocab']);
    const text = bellCardText(must(card));
    expect(text.title).toBe('Period 2 has ended.');
    expect(text.body).toBe('2 assignments are still open for Period 2.');
    expect(text.primary).toBe('Close for Period 2');
  });

  it('names a single assignment and hides it once kept open for the day (B2)', () => {
    const sources = [
      source(
        'a',
        'Cells Quiz',
        {
          P2: row('Period 2', { rosterId: 'r2', openedAt: NOW - 90 * 60_000 }),
        },
        { r2: rang }
      ),
    ];
    const card = must(bellCard(sources, NOW, new Set()));
    expect(bellCardText(card).body).toBe(
      'Cells Quiz is still open for Period 2.'
    );
    expect(bellCardText(card).primary).toBe('Close Period 2');
    expect(
      bellCard(sources, NOW, new Set([card.entries[0].dismissKey]))
    ).toBeNull();
  });

  it('shows nothing while the bell has not rung or the class closes itself', () => {
    const during = source(
      'a',
      'Cells Quiz',
      {
        P2: row('Period 2', { rosterId: 'r2', openedAt: NOW - HOUR }),
      },
      { r2: { openAt: NOW - HOUR, closeAt: NOW + HOUR } }
    );
    const timed = source(
      'b',
      'Vocab',
      {
        P2: row('Period 2', { rosterId: 'r2', closeAt: NOW + HOUR }),
      },
      { r2: rang }
    );
    expect(bellCard([during, timed], NOW, new Set())).toBeNull();
  });

  it('offers Schedule for a class closed by its end time today (B3)', () => {
    const s = source('a', 'Cells Quiz', {
      P2: row('Period 2', { openAt: NOW - 2 * HOUR, closeAt: NOW - HOUR }),
    });
    const card = must(bellCard([s], NOW, new Set()));
    expect(card.kind).toBe('clock');
    expect(bellCardText(card)).toMatchObject({
      body: 'Cells Quiz closed for Period 2.',
      primary: 'Schedule',
      secondary: 'Dismiss',
    });
    expect(bellCard([{ ...s, canMakeUp: false }], NOW, new Set())).toBeNull();
  });

  it('lists work open since an earlier day with no bell (B4)', () => {
    const s = source('a', 'Cells Quiz', {
      P2: row('Period 2', { openedAt: NOW - 24 * HOUR }),
    });
    const card = must(bellCard([s], NOW, new Set()));
    expect(card.kind).toBe('stale');
    const text = bellCardText(card);
    expect(text.title).toBe('Still open from yesterday');
    expect(text.entryLine(card.entries[0])).toBe('Cells Quiz for Period 2');
  });

  it('puts the bell card ahead of older open work', () => {
    const old = source('a', 'Old Quiz', {
      P1: row('Period 1', { openedAt: NOW - 48 * HOUR }),
    });
    const now = source(
      'b',
      'Cells Quiz',
      {
        P2: row('Period 2', { rosterId: 'r2', openedAt: NOW - 90 * 60_000 }),
      },
      { r2: rang }
    );
    expect(bellCard([old, now], NOW, new Set())?.kind).toBe('bell');
  });
});
