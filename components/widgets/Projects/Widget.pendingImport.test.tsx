import { useState } from 'react';
import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ProjectsConfig, WidgetData } from '@/types';
import { ProjectsWidget } from './Widget';

const updateWidget = vi.hoisted(() => vi.fn());
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ updateWidget, addToast: vi.fn(), rosters: [] }),
}));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 't1' }, canAccessFeature: () => false }),
}));
vi.mock('@/hooks/useStartingRosterId', () => ({
  useStartingRosterId: () => '',
}));
vi.mock('@/hooks/useProjectLibrary', () => ({
  useProjectLibrary: () => ({ projects: [{ id: 'p1', title: 'Poster' }] }),
}));
vi.mock('@/hooks/useProjectRun', () => ({
  useProjectRun: () => ({
    groups: [],
    ensureRun: () => Promise.resolve(),
    importGroups: () =>
      Promise.resolve({ groupsWritten: 1, membersResolved: 1 }),
  }),
}));
vi.mock('./components/ProjectsManager', () => ({
  ProjectsManager: ({
    onSetupGroups,
  }: {
    onSetupGroups: (id: string) => void;
  }) => <button onClick={() => onSetupGroups('p1')}>Set up groups</button>,
}));
vi.mock('./components/ProjectBoardView', () => ({
  ProjectBoardView: () => <div>Board</div>,
}));
const commit = vi.hoisted(() => ({
  run: null as null | ((entries: unknown[]) => Promise<unknown>),
}));
vi.mock('./components/ProjectSetupGroupsModal', () => ({
  ProjectSetupGroupsModal: ({
    onCommit,
  }: {
    onCommit: (entries: unknown[]) => Promise<unknown>;
  }) => {
    commit.run = onCommit;
    return <div>Import groups</div>;
  },
}));

const pendingImport = {
  rosterId: 'r1',
  groups: [],
} as unknown as ProjectsConfig['pendingImport'];

describe('Projects groups sent from Group Maker', () => {
  it('stay cleared after they are accepted', async () => {
    let config: ProjectsConfig = {
      projectId: null,
      view: 'manager',
      pendingImport,
    };
    const Host = () => {
      const [saved, setSaved] = useState(config);
      updateWidget.mockImplementation(
        (_id: string, updates: { config: Partial<ProjectsConfig> }) =>
          setSaved((prev) => {
            config = { ...prev, ...updates.config };
            return config;
          })
      );
      const widget = {
        id: 'w1',
        type: 'projects',
        config: saved,
      } as unknown as WidgetData;
      return <ProjectsWidget widget={widget} />;
    };
    render(<Host />);
    act(() => screen.getByText('Set up groups').click());
    await act(async () => {
      await commit.run?.([{ id: 'g1', classId: 'class-a' }]);
    });
    expect(config).toMatchObject({
      view: 'board',
      projectId: 'p1',
      boardClassId: 'class-a',
      pendingImport: null,
    });
  });
});
