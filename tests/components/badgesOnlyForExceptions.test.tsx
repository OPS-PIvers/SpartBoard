import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StatusPill } from '@/components/admin/Organization/components/primitives';
import { StateBadge } from '@/components/professionalLearning/learn/ModuleRow';
import { ResultsOverrideBadge } from '@/components/widgets/QuizWidget/components/results/StudentResultsControl';

vi.mock('@/context/useDashboard', () => ({ useDashboard: () => ({}) }));

describe('badges are only for exceptions', () => {
  it('shows a normal organization status as text', () => {
    render(<StatusPill status="active" />);
    expect(screen.getByText('Active')).not.toHaveClass('rounded-full');
  });

  it('keeps a badge for an organization status that needs attention', () => {
    render(<StatusPill status="invited" />);
    expect(screen.getByText('Invited')).toHaveClass('rounded-full');
  });

  it('badges only an overdue module', () => {
    render(
      <>
        <StateBadge state="completed" />
        <StateBadge state="overdue" />
      </>
    );
    expect(screen.getByText('Completed')).not.toHaveClass('rounded-full');
    expect(screen.getByTestId('status-badge')).toHaveTextContent('Overdue');
  });

  it('shows a results override as text unless results are hidden', () => {
    const { rerender } = render(
      <ResultsOverrideBadge
        override={{
          mode: 'shown',
          visibility: 'score-only',
          publishedAt: 1,
        }}
      />
    );
    expect(screen.getByTestId('session-note')).toHaveTextContent(
      'Shown · score'
    );
    rerender(
      <ResultsOverrideBadge override={{ mode: 'hidden', publishedAt: 1 }} />
    );
    expect(screen.getByTestId('session-badge')).toHaveTextContent('Hidden');
  });
});
