import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import { ProfessionalLearningPage } from '@/components/professionalLearning/ProfessionalLearningPage';

const h = vi.hoisted(() => ({ loaded: true, failed: false }));
const NOW = Date.now();
const DAY = 86_400_000;
const learningModule = (id: string, title: string) => ({
  id,
  title,
  objective: '',
  hours: 1,
  parts: [],
  status: 'published',
  ownerEmail: 'other@example.com',
  ownerName: 'Ada Lee',
});
const modules = [
  learningModule('m1', 'Data privacy'),
  learningModule('m2', 'Fire drills'),
];

vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn() }),
}));
vi.mock('@/components/professionalLearning/useLearningRole', () => ({
  useLearningRole: () => ({
    ready: true,
    role: 'manager',
    buildingAdmin: false,
  }),
}));
vi.mock('@/components/professionalLearning/useLearningConfig', () => ({
  useLearningConfig: () => ({ config: null }),
}));
vi.mock('@/components/professionalLearning/useModules', () => ({
  useModules: () =>
    h.loaded
      ? { modules, paths: [], error: false }
      : { modules: null, paths: null, error: false },
}));
vi.mock('@/components/professionalLearning/useLearnerData', () => ({
  useLearnerData: () =>
    h.loaded
      ? {
          facts: {},
          modules: new Map(modules.map((m) => [m.id, m])),
          paths: new Map(),
          mine: [
            { id: 'a1', moduleId: 'm1', dueAt: NOW - DAY, assignedAt: NOW },
            { id: 'a2', moduleId: 'm2', dueAt: NOW + DAY, assignedAt: NOW },
          ],
          progress: new Map(),
          records: [],
          error: false,
        }
      : {
          facts: null,
          modules: h.failed ? new Map() : null,
          paths: h.failed ? new Map() : null,
          mine: null,
          error: h.failed,
        },
}));
vi.mock('@/components/professionalLearning/learn/ModuleView', () => ({
  ModuleView: ({ module }: { module: { title: string } }) => (
    <p>Player for {module.title}</p>
  ),
}));

const show = (framed: boolean) =>
  render(
    <AuthContext.Provider
      value={
        {
          user: { uid: 'u1', email: 'me@example.com' },
          canAccessFeature: () => framed,
        } as unknown as AuthContextType
      }
    >
      <ProfessionalLearningPage />
    </AuthContext.Provider>
  );

describe.each([true, false])(
  'ProfessionalLearningPage, page frame %s',
  (framed) => {
    beforeEach(() => {
      h.loaded = true;
      window.history.replaceState(null, '', '/learning');
    });

    it('opens a module from its row and goes back to the list', () => {
      show(framed);
      expect(screen.getByText('Overdue', { selector: 'span' })).toHaveClass(
        'rounded-full'
      );
      fireEvent.click(screen.getByRole('button', { name: /Data privacy/ }));
      expect(screen.getByText('Player for Data privacy')).toBeInTheDocument();
      expect(
        screen.queryByRole('heading', { level: 2, name: 'Required' })
      ).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Back to Required' }));
      expect(
        screen.getByRole('button', { name: /Fire drills/ })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Back to board' })
      ).toBeInTheDocument();
    });

    it('says when a linked module is gone and still lists the rest', () => {
      window.history.replaceState(null, '', '/learning?module=nope');
      show(framed);
      expect(
        screen.getByText('This module isn’t available.')
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /Data privacy/ })
      ).toBeInTheDocument();
    });

    it('has one title and one New module button on Modules', () => {
      show(framed);
      fireEvent.click(screen.getByRole('button', { name: 'Modules' }));
      expect(
        screen.getAllByRole('heading', { level: 2, name: 'Modules' })
      ).toHaveLength(1);
      expect(
        screen.getAllByRole('button', { name: 'New module' })
      ).toHaveLength(1);
      expect(screen.getByText('Fire drills')).toBeInTheDocument();
    });
  }
);

it('shows the tab title and placeholder rows while the framed page loads', () => {
  h.loaded = false;
  window.history.replaceState(null, '', '/learning');
  show(true);
  expect(
    screen.getByRole('heading', { level: 2, name: 'Required' })
  ).toBeInTheDocument();
  expect(screen.getByRole('status', { name: 'Loading' })).toBeInTheDocument();
});

it('says it could not load when assignments are refused', () => {
  h.loaded = false;
  h.failed = true;
  window.history.replaceState(null, '', '/learning');
  try {
    show(true);
    expect(screen.getByRole('alert')).toHaveTextContent("couldn't load");
  } finally {
    h.failed = false;
  }
});
