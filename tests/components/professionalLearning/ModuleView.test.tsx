import { describe, expect, it, vi } from 'vitest';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { ModuleView } from '@/components/professionalLearning/learn/ModuleView';
import { newModule } from '@/config/professionalLearningModules';
import { parseProgress } from '@/config/professionalLearningDelivery';

const { completePart, watchPartSessions } = vi.hoisted(() => ({
  completePart: vi.fn(() => Promise.resolve('in-progress')),
  watchPartSessions: vi.fn(
    (_id: string, onChange: (m: Map<string, unknown>) => void) => {
      onChange(
        new Map([
          [
            'quiz',
            {
              kind: 'quiz',
              itemId: 'q1',
              sessionId: 's1',
              variant: '',
              code: 'ABC123',
            },
          ],
        ])
      );
      return () => undefined;
    }
  ),
}));
vi.mock('@/components/professionalLearning/data/learningDelivery', () => ({
  completePart,
  watchPartSessions,
}));

const module = {
  ...newModule('m1', 'a@orono.k12.mn.us', 'A', 1),
  title: 'Data privacy',
  status: 'published' as const,
  parts: [
    {
      id: 'read',
      kind: 'link' as const,
      title: 'Read the policy',
      url: 'https://example.org',
      requirement: { kind: 'view' as const },
    },
    {
      id: 'think',
      kind: 'reflection' as const,
      title: 'Reflect',
      prompt: 'What changes for you?',
      requirement: { kind: 'submit' as const },
    },
  ],
};

describe('ModuleView', () => {
  it('opens the first Part and locks the one behind it', () => {
    render(
      <ModuleView
        module={module}
        progress={undefined}
        dueAt={null}
        now={1}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByRole('button', { name: 'Open link' })).toBeTruthy();
    expect(screen.getByText(/Reflection · Locked/)).toBeTruthy();
    expect(screen.queryByText('What changes for you?')).toBeNull();
  });

  it('shows the reflection once the link is done', () => {
    render(
      <ModuleView
        module={module}
        progress={parseProgress('m1', { parts: { read: { at: 5 } } })}
        dueAt={0}
        now={1}
        onClose={vi.fn()}
      />
    );
    expect(screen.queryByRole('button', { name: 'Open link' })).toBeNull();
    expect(screen.getByText('What changes for you?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Submit' })).toBeTruthy();
    expect(screen.getByText('Overdue')).toBeTruthy();
  });

  it('opens a quiz Part and checks the work on return', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const quizModule = {
      ...module,
      parts: [
        {
          id: 'quiz',
          kind: 'quiz' as const,
          title: 'Privacy check',
          itemId: 'q1',
          requirement: { kind: 'score' as const, minPercent: 80 },
        },
      ],
    };
    render(
      <ModuleView
        module={quizModule}
        progress={undefined}
        dueAt={null}
        now={1}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByText('Score 80% or higher.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open activity' }));
    expect(open).toHaveBeenCalledWith(
      `${window.location.origin}/quiz?code=ABC123`,
      '_blank',
      'noopener,noreferrer'
    );
    expect(completePart).not.toHaveBeenCalled();
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(completePart).toHaveBeenCalledWith('m1', 'quiz', undefined);
    open.mockRestore();
  });

  it('says an activity Part is not ready when it has no session', () => {
    const videoModule = {
      ...module,
      parts: [
        {
          id: 'video',
          kind: 'video-activity' as const,
          title: 'Watch',
          itemId: 'v1',
          requirement: { kind: 'view' as const },
        },
      ],
    };
    render(
      <ModuleView
        module={videoModule}
        progress={undefined}
        dueAt={null}
        now={1}
        onClose={vi.fn()}
      />
    );
    expect(screen.queryByRole('button', { name: 'Open activity' })).toBeNull();
    expect(screen.getByText("This Part isn't available yet.")).toBeTruthy();
  });

  it('checks in to an Event before an earlier Part is done, then asks for the check-out code', async () => {
    window.history.replaceState(null, '', '/learning?module=m1&code=abc234');
    const withEvent = {
      ...module,
      parts: [
        ...module.parts,
        {
          id: 'pd',
          kind: 'event' as const,
          title: 'Workshop',
          prompt: 'Oct 14, media center',
          requirement: { kind: 'submit' as const },
        },
      ],
    };
    const { rerender } = render(
      <ModuleView
        module={withEvent}
        progress={undefined}
        dueAt={null}
        now={1}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByText('Oct 14, media center')).toBeTruthy();
    expect(screen.getByLabelText('Check-in code')).toHaveProperty(
      'value',
      'abc234'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Check in' }));
    await waitFor(() =>
      expect(completePart).toHaveBeenCalledWith('m1', 'pd', { code: 'abc234' })
    );
    rerender(
      <ModuleView
        module={withEvent}
        progress={{
          moduleId: 'm1',
          state: 'in-progress',
          parts: {},
          checkedIn: { pd: Date.UTC(2026, 9, 14, 20, 30) },
          startedAt: 1,
          completedAt: null,
        }}
        dueAt={null}
        now={1}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByRole('button', { name: 'Check out' })).toBeTruthy();
    expect(screen.getByText(/^Checked in at/)).toBeTruthy();
    window.history.replaceState(null, '', '/');
  });

  it('counts attempts on a capped quiz Part and says who to ask when they run out', () => {
    const HOUR = 3600_000;
    const capped = {
      ...module,
      ownerName: 'Pat Lee',
      parts: [
        {
          id: 'quiz',
          kind: 'quiz' as const,
          title: 'Privacy check',
          itemId: 'q1',
          requirement: {
            kind: 'score' as const,
            minPercent: 80,
            maxAttempts: 3,
            waitHours: 24,
          },
        },
      ],
    };
    const now = 100 * HOUR;
    const { rerender } = render(
      <ModuleView
        module={capped}
        progress={parseProgress('m1', {
          attempts: { quiz: { used: 1, failedAt: now - 2 * HOUR, extra: 0 } },
        })}
        dueAt={null}
        now={now}
        onClose={vi.fn()}
      />
    );
    expect(
      screen.getByText(
        /^Score 80% or higher\. Attempt 2 of 3\. Your next attempt opens/
      )
    ).toBeTruthy();
    rerender(
      <ModuleView
        module={capped}
        progress={parseProgress('m1', {
          attempts: { quiz: { used: 3, failedAt: now - 30 * HOUR, extra: 0 } },
        })}
        dueAt={null}
        now={now}
        onClose={vi.fn()}
      />
    );
    expect(
      screen.getByText(
        'You have used all 3 attempts. Ask Pat Lee for another attempt.'
      )
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open activity' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Check my work' })).toBeNull();
  });
});
