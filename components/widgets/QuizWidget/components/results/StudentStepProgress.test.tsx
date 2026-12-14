import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StudentStepProgress } from './StudentAnswerLine';

const NOW = Date.UTC(2026, 9, 2, 18, 0, 0);

afterEach(() => vi.useRealTimers());

function renderLine(
  props: Partial<React.ComponentProps<typeof StudentStepProgress>>
) {
  vi.useFakeTimers({ now: NOW });
  return render(
    <StudentStepProgress
      progress={{ furthestStepIdx: 6, updatedAt: NOW }}
      tracked
      stepCount={12}
      {...props}
    />
  );
}

describe('StudentStepProgress', () => {
  it('reads "Slide 7 of 12 · active 2 days ago"', () => {
    renderLine({
      progress: {
        furthestStepIdx: 6,

        updatedAt: NOW - 2 * 24 * 60 * 60_000,
      },
    });
    expect(
      screen.getByText('Slide 7 of 12 · active 2 days ago')
    ).toBeInTheDocument();
  });

  it.each([
    [30_000, 'active just now'],
    [5 * 60_000, 'active 5 minutes ago'],
    [60 * 60_000, 'active 1 hour ago'],
    [3 * 60 * 60_000, 'active 3 hours ago'],
    [24 * 60 * 60_000, 'active 1 day ago'],
  ])('formats an age of %i ms', (age, label) => {
    renderLine({
      progress: { furthestStepIdx: 0, updatedAt: NOW - age },
    });
    expect(screen.getByText(`Slide 1 of 12 · ${label}`)).toBeInTheDocument();
  });

  it('drops the time while the server timestamp is pending', () => {
    renderLine({
      progress: { furthestStepIdx: 2, updatedAt: null },
    });
    expect(screen.getByText('Slide 3 of 12')).toBeInTheDocument();
  });

  it('never shows a slide past the last one', () => {
    renderLine({
      progress: { furthestStepIdx: 40, updatedAt: null },
    });
    expect(screen.getByText('Slide 12 of 12')).toBeInTheDocument();
  });

  it('omits the total when the step count is unknown', () => {
    renderLine({ stepCount: null });
    expect(screen.getByText('Slide 7 · active just now')).toBeInTheDocument();
  });

  it('says "Not tracked" for a student with no progress on an older session', () => {
    renderLine({ tracked: false, progress: undefined });
    expect(screen.getByText('Not tracked')).toBeInTheDocument();
  });

  it('shows progress recorded on an older session', () => {
    renderLine({ tracked: false });
    expect(
      screen.getByText('Slide 7 of 12 · active just now')
    ).toBeInTheDocument();
  });

  it('renders nothing for a tracked student with no progress doc yet', () => {
    const { container } = renderLine({ progress: undefined });
    expect(container).toBeEmptyDOMElement();
  });
});
