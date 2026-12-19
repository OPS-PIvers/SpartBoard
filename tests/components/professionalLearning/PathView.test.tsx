import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PathView } from '@/components/professionalLearning/learn/PathView';
import { newModule } from '@/config/professionalLearningModules';
import { newPath, type LearningPath } from '@/config/professionalLearningPaths';
import type { LearningProgress } from '@/config/professionalLearningDelivery';

const { completePart } = vi.hoisted(() => ({
  completePart: vi.fn(() => Promise.resolve('completed')),
}));
vi.mock('@/components/professionalLearning/data/learningDelivery', () => ({
  completePart,
}));
vi.mock('@/components/professionalLearning/useLearningConfig', () => ({
  useLearningConfig: () => ({
    config: { positions: [], tags: [] },
    error: false,
  }),
}));

const mod = (id: string, title: string) => ({
  ...newModule(id, 'a@orono.k12.mn.us', 'A', 1),
  title,
  status: 'published' as const,
});
const modules = new Map([
  ['m1', mod('m1', 'Classroom routines')],
  ['m2', mod('m2', 'Data privacy')],
]);
const path: LearningPath = {
  ...newPath('p1', 'a@orono.k12.mn.us', 'A', 1),
  title: 'New teacher onboarding',
  status: 'published',
  nodes: [
    { id: 'a', moduleId: 'm1', next: { kind: 'go', to: 'b' } },
    { id: 'b', moduleId: 'm2', next: { kind: 'go', to: '' } },
  ],
};
const done = (moduleId: string): LearningProgress => ({
  moduleId,
  state: 'completed',
  parts: { p: { at: 1 } },
  startedAt: 1,
  completedAt: 1,
});
const facts = {
  email: 't@orono.k12.mn.us',
  positionId: '',
  buildingIds: [],
  buildingLevels: [],
};

const view = (
  progress: Map<string, LearningProgress>,
  onOpenModule = vi.fn()
) =>
  render(
    <PathView
      path={path}
      modules={modules}
      progress={progress}
      facts={facts}
      dueAt={null}
      now={5}
      onClose={vi.fn()}
      onOpenModule={onOpenModule}
    />
  );

describe('PathView', () => {
  it('opens the next module on the route', () => {
    const onOpenModule = vi.fn();
    view(new Map([['m1', done('m1')]]), onOpenModule);
    expect(screen.getByText('Next: Module 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(onOpenModule).toHaveBeenCalledWith('m2');
    expect(completePart).not.toHaveBeenCalled();
  });

  it('asks once for the record of a route finished before the path was assigned', async () => {
    completePart.mockClear();
    view(
      new Map([
        ['m1', done('m1')],
        ['m2', done('m2')],
      ])
    );
    await waitFor(() => expect(completePart).toHaveBeenCalledTimes(1));
    expect(completePart).toHaveBeenCalledWith('p1', 'path');
    expect(screen.getByText('Saving your record.')).toBeTruthy();
  });

  it('points to the certificate once the path is completed', () => {
    completePart.mockClear();
    view(
      new Map([
        ['m1', done('m1')],
        ['m2', done('m2')],
        ['p1', done('p1')],
      ])
    );
    expect(
      screen.getByText(
        'Path completed. The certificate is on the Completed tab.'
      )
    ).toBeTruthy();
    expect(completePart).not.toHaveBeenCalled();
  });
});
