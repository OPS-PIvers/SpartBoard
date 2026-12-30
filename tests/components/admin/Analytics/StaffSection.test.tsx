import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import {
  normalizeAnalyticsResponse,
  type KpiUser,
} from '@/components/admin/Analytics/analyticsData';
import { StaffSection } from '@/components/admin/Analytics/StaffSection';

vi.mock('@/hooks/useSubjects', () => ({
  useSubjects: () => ({ byId: new Map() }),
}));

const NOW = Date.parse('2026-12-30T12:00:00Z');
const user = (email: string, grade: string): KpiUser => ({
  email,
  buildings: [],
  lastSignInMs: NOW,
  lastEditMs: NOW,
  hasDashboard: true,
  isMonthlyActive: true,
  isWeeklyActive: true,
  isDailyActive: true,
  grades: [grade],
});
const data = normalizeAnalyticsResponse({
  meta: { computedAt: NOW, nextRecomputeAt: 0, computeDurationMs: 0 },
});

it('drops a grade pick that the selected building does not teach', () => {
  const onPeople = vi.fn();
  const { rerender } = render(
    <StaffSection
      data={data}
      users={[user('a@x', '5'), user('b@x', '4')]}
      onPeople={onPeople}
    />
  );
  fireEvent.change(screen.getByLabelText('Filter by grade'), {
    target: { value: '5' },
  });
  expect(screen.getByRole('button', { name: /Today/ })).toHaveTextContent('1');

  rerender(
    <StaffSection
      data={data}
      users={[user('c@x', '9'), user('d@x', '10'), user('e@x', '9')]}
      onPeople={onPeople}
    />
  );
  expect(screen.getByRole('button', { name: /Today/ })).toHaveTextContent('3');
});
