import { describe, expect, it } from 'vitest';
import type { PeriodAccess } from '@/types';
import { assignCreatedToast } from './assignToast';

const NOW = 1_000_000;
const row = (over: Partial<PeriodAccess>): PeriodAccess => ({
  state: 'open',
  openAt: null,
  closeAt: null,
  bellPeriodId: null,
  verified: true,
  label: 'Period 1',
  ...over,
});

describe('assignCreatedToast', () => {
  it('asks for Play when the quiz starts paused', () => {
    expect(assignCreatedToast({ initialStatus: 'paused' }, 'copied', NOW)).toBe(
      'Student link copied. Press Play when you’re ready to start.'
    );
  });

  it('asks for each class Start on a Manual quiz', () => {
    const periodAccess = {
      a: row({ state: 'closed' }),
      b: row({ state: 'closed' }),
    };
    expect(
      assignCreatedToast(
        { initialStatus: 'active', periodAccess },
        'copied',
        NOW
      )
    ).toBe('Student link copied. Start each class when you’re ready.');
  });

  it('says each student starts at their own time when every class starts closed', () => {
    const periodAccess = {
      a: row({ state: 'closed', closedAt: NOW }),
      b: row({ state: 'closed', closedAt: NOW }),
    };
    expect(
      assignCreatedToast({ initialStatus: 'active', periodAccess }, 'none', NOW)
    ).toBe('Assignment created. Each student can start at their own time.');
  });

  it('names the scheduled time when a class opens later', () => {
    const periodAccess = { a: row({ openAt: NOW + 60_000 }) };
    expect(
      assignCreatedToast({ initialStatus: 'active', periodAccess }, 'none', NOW)
    ).toBe('Assignment created. Each class opens at its scheduled time.');
  });

  it('says students can join when every class is open now', () => {
    const periodAccess = { a: row({ openAt: NOW - 1 }) };
    expect(
      assignCreatedToast(
        { initialStatus: 'active', periodAccess },
        'failed',
        NOW
      )
    ).toBe(
      'Assignment created. The student link could not be copied. Students can join now.'
    );
  });

  it('names the open time of a later quiz with no class rows', () => {
    expect(
      assignCreatedToast(
        { initialStatus: 'active', openAt: NOW + 1 },
        'copied',
        NOW
      )
    ).toBe('Student link copied. The quiz opens at its scheduled time.');
  });
});
