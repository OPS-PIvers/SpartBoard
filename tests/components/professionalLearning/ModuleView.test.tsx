import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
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
    expect(screen.getByText(/Part 2 · Reflection · Locked/)).toBeTruthy();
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
});
