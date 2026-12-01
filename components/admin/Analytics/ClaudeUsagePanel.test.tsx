import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import { ClaudeUsagePanel } from './ClaudeUsagePanel';
import type { ClaudeUsage } from './AnalyticsManager';

const usage: ClaudeUsage = {
  windowDays: 30,
  connected: 7,
  makers: 4,
  changes: 123,
  byItemType: { quiz: 80, hologram: 3 },
  byAction: { create: 50, update: 70, restore: 3 },
  days: Array.from({ length: 30 }, (_, i) => ({
    date: `2026-10-${String(i + 1).padStart(2, '0')}`,
    changes: i,
    users: 1,
  })),
  users: [
    {
      email: 'teacher@orono.k12.mn.us',
      changes: 12,
      creates: 5,
      lastAt: Date.UTC(2026, 9, 14),
      connected: true,
    },
  ],
};

describe('ClaudeUsagePanel', () => {
  afterEach(() => {
    cleanup();
  });

  it('shows the not-ready message without usage', () => {
    render(<ClaudeUsagePanel usage={undefined} />);
    expect(
      screen.getByText(/after the next scheduled update/i)
    ).toBeInTheDocument();
  });

  it('shows KPIs, item types and user rows', () => {
    render(<ClaudeUsagePanel usage={usage} />);
    expect(screen.getByText('7')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getByText('123')).toBeInTheDocument();
    expect(screen.getByText('Quizzes')).toBeInTheDocument();
    expect(screen.getByText('hologram')).toBeInTheDocument();
    const row = screen.getByText('teacher@orono.k12.mn.us').closest('tr');
    expect(row).not.toBeNull();
    expect(
      within(row as HTMLElement).getByText('Connected')
    ).toBeInTheDocument();
  });
});
