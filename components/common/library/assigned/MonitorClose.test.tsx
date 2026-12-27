import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PeriodAccess } from '@/types';
import { PeriodBar } from '@/components/widgets/QuizWidget/components/monitor/PeriodBar';
import { MonitorClose } from './MonitorClose';

const flag = vi.hoisted(() => ({ on: true }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ canAccessFeature: () => flag.on }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ rosters: [] }),
}));
vi.mock('@/hooks/useViewAsOutward', () => ({
  VIEW_AS_WRITES: { end: [] },
  useViewAsOutward: () => ({ locked: false, audit: vi.fn() }),
}));
vi.mock('./RunMakeUp', () => ({
  RunMakeUp: (p: {
    classKey: string | null;
    onDone: (closed: boolean) => void;
  }) => (
    <button onClick={() => p.onDone(true)}>{`make-up ${p.classKey}`}</button>
  ),
}));

const access = (label: string, state: PeriodAccess['state']): PeriodAccess => ({
  state,
  openAt: null,
  closeAt: null,
  bellPeriodId: null,
  verified: true,
  label,
  rosterId: label,
});
const done = () => Promise.resolve();
const onClosed = vi.fn();

function show(periodAccess: Record<string, PeriodAccess>, selected: string) {
  render(
    <MonitorClose
      kind="mini-app"
      run={{ id: 'a1', teacherUid: 't1', status: 'active', periodAccess }}
      title="Fractions"
      collections={{ sessionCollection: 's', assignmentCollection: 'a' }}
      lifecycle={{ end: done, reopen: done }}
      onClosed={onClosed}
    >
      <PeriodBar
        periodAccess={periodAccess}
        selected={selected}
        onSelect={vi.fn()}
        onStart={done}
        onPause={done}
        onExtend={done}
        extendMs={300_000}
      />
    </MonitorClose>
  );
}

beforeEach(() => {
  flag.on = true;
  onClosed.mockClear();
});

describe('MonitorClose', () => {
  it('closes the class on screen and leaves the monitor', async () => {
    show({ p1: access('P1', 'open'), p2: access('P2', 'open') }, 'p2');
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await userEvent.click(screen.getByRole('button', { name: 'make-up p2' }));
    expect(onClosed).toHaveBeenCalledOnce();
  });

  it('offers the buttons for an only class without picking it', async () => {
    show({ p1: access('P1', 'paused') }, '');
    expect(screen.getByRole('button', { name: 'Resume' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('button', { name: 'make-up null' })).toBeTruthy();
  });

  it('changes nothing without the flag', () => {
    flag.on = false;
    show({ p1: access('P1', 'paused') }, 'p1');
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Start' })).toBeTruthy();
  });
});
