import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ModuleView } from '@/components/professionalLearning/learn/ModuleView';
import { newModule } from '@/config/professionalLearningModules';
import { parseProgress } from '@/config/professionalLearningDelivery';

vi.mock('@/components/professionalLearning/data/learningDelivery', () => ({
  completePart: vi.fn(),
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
});
