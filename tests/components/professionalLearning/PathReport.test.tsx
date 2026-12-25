import { describe, expect, it, vi } from 'vitest';
import type { ReactElement } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import {
  fireEvent,
  render as rtlRender,
  screen,
  waitFor,
} from '@testing-library/react';
import { PathReport } from '@/components/professionalLearning/manage/PathReport';
import { newModule } from '@/config/professionalLearningModules';
import { newPath, type LearningPath } from '@/config/professionalLearningPaths';
import type { PathReport as Report } from '@/config/professionalLearningReports';

const render = (ui: ReactElement) =>
  rtlRender(
    <AuthContext.Provider
      value={
        {
          ensureGoogleScope: mocks.scope,
          canAccessFeature: () => false,
        } as never
      }
    >
      {ui}
    </AuthContext.Provider>
  );

const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  sheet: vi.fn(),
  scope: vi.fn(),
}));
vi.mock('@/components/professionalLearning/data/learningDelivery', () => ({
  loadPathReport: mocks.load,
}));
vi.mock('@/utils/reportSheet', () => ({ createReportSheet: mocks.sheet }));

const mod = (id: string, title: string) => ({
  ...newModule(id, 'a@orono.k12.mn.us', 'A', 1),
  title,
  status: 'published' as const,
});
const modules = [mod('m1', 'Classroom routines'), mod('m2', 'Data privacy')];
const path: LearningPath = {
  ...newPath('p1', 'a@orono.k12.mn.us', 'A', 1),
  title: 'New teacher onboarding',
  status: 'published',
  nodes: [
    {
      id: 'a',
      moduleId: 'm1',
      next: {
        kind: 'position',
        branches: [{ ids: ['para'], to: '' }],
        otherwise: 'b',
      },
    },
    { id: 'b', moduleId: 'm2', next: { kind: 'go', to: '' } },
  ],
};
const REPORT: Report = {
  assigned: { people: 9, finished: 4, inProgress: 3, notStarted: 2 },
  others: { finished: 0, inProgress: 0 },
  nodes: { a: { reached: 7, finished: 6 }, b: { reached: 4, finished: 2 } },
  lines: { '|to': 7, 'a|0': 2, 'a|otherwise': 4, 'b|to': 2 },
};

describe('PathReport', () => {
  it('draws counts on the map and exports modules and routes', async () => {
    mocks.load.mockResolvedValue(REPORT);
    mocks.scope.mockResolvedValue('token');
    mocks.sheet.mockResolvedValue('https://docs.google.com/spreadsheets/d/x');
    render(
      <PathReport
        path={path}
        modules={modules}
        config={{ positions: [{ id: 'para', name: 'Para' }], tags: [] }}
        onClose={vi.fn()}
      />
    );
    expect(await screen.findByText('6 of 7 finished')).toBeTruthy();
    expect(screen.getByText('2 of 4 finished')).toBeTruthy();
    expect(screen.getByTitle('Para: 2 people')).toBeTruthy();
    expect(screen.getByTitle('Everyone else: 4 people')).toBeTruthy();
    expect(screen.queryByText('Without an assignment')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Export to Sheets' }));
    await waitFor(() => expect(mocks.sheet).toHaveBeenCalled());
    const tabs = mocks.sheet.mock.calls[0][2] as {
      title: string;
      rows: unknown[][];
    }[];
    expect(tabs.map((t) => t.title)).toEqual(['Summary', 'Modules', 'Routes']);
    expect(tabs[1].rows[1]).toEqual([1, 'Classroom routines', 7, 6]);
    expect(tabs[2].rows).toContainEqual([
      '1. Classroom routines',
      'Everyone else',
      '2. Data privacy',
      4,
    ]);
    expect(tabs[2].rows).toContainEqual([
      '1. Classroom routines',
      'Para',
      'Finish',
      2,
    ]);
    expect(await screen.findByText('Open sheet')).toBeTruthy();
  });
});
