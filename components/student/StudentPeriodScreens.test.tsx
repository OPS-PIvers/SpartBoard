import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import '@/i18n';
import type { PeriodAccess } from '@/types';
import { periodLockState } from './periodLockState';
import { StudentPeriodLockedScreen } from './StudentPeriodScreens';

const NOW = 1_700_000_000_000;

const show = (over: Partial<PeriodAccess>) =>
  render(
    <StudentPeriodLockedScreen
      title="Cells"
      lock={periodLockState(
        {
          periodAccess: {
            c1: {
              state: 'closed',
              openAt: null,
              closeAt: null,
              bellPeriodId: null,
              verified: true,
              label: 'P1',
              ...over,
            },
          },
        },
        ['c1'],
        NOW,
        's1'
      )}
    />
  );

const heading = () => screen.getByRole('heading').textContent;

describe('StudentPeriodLockedScreen', () => {
  it('says the activity is closed once the teacher closed the class', () => {
    show({ closedAt: NOW - 1 });
    expect(heading()).toBe('This activity is closed');
    expect(screen.queryByText(/Keep this tab open/)).toBeNull();
  });

  it('says the activity is closed once the class close time passed', () => {
    show({ state: 'open', closeAt: NOW - 1 });
    expect(heading()).toBe('This activity is closed');
  });

  it('says Paused for a paused student with no answers', () => {
    show({ state: 'paused' });
    expect(heading()).toBe('Paused');
    expect(screen.queryByText('Not open yet')).toBeNull();
    expect(screen.getByText(/Keep this tab open/)).toBeInTheDocument();
  });

  it('says Not open yet, never Closed, for a class not opened yet', () => {
    show({});
    expect(heading()).toBe('Not open yet');
    expect(screen.queryByText('Closed')).toBeNull();
  });
});
