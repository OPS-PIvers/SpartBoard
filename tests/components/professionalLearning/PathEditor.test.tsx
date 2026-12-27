import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { PathEditor } from '@/components/professionalLearning/manage/PathEditor';
import { newModule } from '@/config/professionalLearningModules';
import { FINISH, newPath } from '@/config/professionalLearningPaths';

vi.mock('@/components/professionalLearning/data/learningModules', () => ({
  savePath: vi.fn(() => Promise.resolve()),
}));

const mod = (id: string, title: string) => ({
  ...newModule(id, 'a@orono.k12.mn.us', 'A', 1),
  title,
  status: 'published' as const,
});
const modules = [
  {
    ...mod('pre', 'Pretest'),
    parts: [
      {
        id: 'q',
        kind: 'quiz' as const,
        title: 'Pretest quiz',
        itemId: 'q1',
        requirement: { kind: 'submit' as const },
      },
    ],
  },
  mod('full', 'Full course'),
  mod('short', 'Short course'),
  mod('wrap', 'Wrap up'),
];

const editor = () =>
  render(
    <PathEditor
      initial={{ ...newPath('p', 'a@orono.k12.mn.us', 'A', 1), title: 'Path' }}
      isNew
      config={{ positions: [], tags: [] }}
      modules={modules}
      onClose={vi.fn()}
    />
  );

const add = (button: string, module: string) => {
  fireEvent.click(screen.getByRole('button', { name: button }));
  fireEvent.click(screen.getByRole('menuitem', { name: new RegExp(module) }));
};
const order = () =>
  screen
    .getAllByRole('button', { name: /^Module \d+: / })
    .map((b) => b.getAttribute('aria-label'));

describe('PathEditor', () => {
  it('adds modules on lines, heals a removal and undoes it', () => {
    editor();
    add('Add module', 'Pretest');
    add('Add module after module 1', 'Wrap up');
    add('Add module after module 1', 'Full course');
    expect(order()).toEqual([
      'Module 1: Pretest',
      'Module 2: Full course',
      'Module 3: Wrap up',
    ]);

    fireEvent.click(
      screen.getByRole('button', { name: 'Module 2: Full course' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove module 2' }));
    expect(order()).toEqual(['Module 1: Pretest', 'Module 2: Wrap up']);

    fireEvent.keyDown(window, { key: 'z', ctrlKey: true });
    expect(order()).toEqual([
      'Module 1: Pretest',
      'Module 2: Full course',
      'Module 3: Wrap up',
    ]);
    fireEvent.keyDown(window, { key: 'y', ctrlKey: true });
    expect(order()).toEqual(['Module 1: Pretest', 'Module 2: Wrap up']);
  });

  it('names every module lost when the first one keeps the Finish route', () => {
    render(
      <PathEditor
        initial={{
          ...newPath('p', 'a@orono.k12.mn.us', 'A', 1),
          title: 'Path',
          nodes: [
            {
              id: 'a',
              moduleId: 'pre',
              next: {
                kind: 'score',
                partId: 'q',
                minPercent: 80,
                pass: FINISH,
                otherwise: 'b',
              },
            },
            { id: 'b', moduleId: 'full', next: { kind: 'go', to: FINISH } },
          ],
        }}
        isNew
        config={{ positions: [], tags: [] }}
        modules={modules}
        onClose={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Module 1: Pretest' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove module 1' }));
    fireEvent.click(
      screen.getByRole('menuitem', { name: /Also removes Full course/ })
    );
    expect(
      screen.getByText('Removed Full course from the path.')
    ).toBeInTheDocument();
  });

  it('builds a split on the map and keeps one route when the split goes', () => {
    editor();
    add('Add module', 'Pretest');
    add('Add module after module 1', 'Wrap up');
    fireEvent.click(screen.getByRole('button', { name: 'Module 1: Pretest' }));
    fireEvent.change(screen.getByLabelText('What comes after module 1'), {
      target: { value: 'score' },
    });
    add('Add module after module 1, Scored under 80%', 'Full course');
    expect(order()).toEqual([
      'Module 1: Pretest',
      'Module 2: Full course',
      'Module 3: Wrap up',
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Module 1: Pretest' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove module 1' }));
    fireEvent.click(
      screen.getByRole('menuitem', { name: /Keep Scored 80% or more/ })
    );
    expect(order()).toEqual(['Module 1: Wrap up']);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Removed Full course from the path.'
    );
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Undo' }).at(-1) as HTMLElement
    );
    expect(order()).toHaveLength(3);
    expect(screen.queryByRole('status')).toBeNull();
  });
});
