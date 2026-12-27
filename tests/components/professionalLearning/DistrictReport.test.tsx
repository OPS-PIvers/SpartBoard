import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { AuthContext } from '@/context/AuthContextValue';
import {
  fireEvent,
  render as rtlRender,
  screen,
  waitFor,
} from '@testing-library/react';
import { DistrictReport } from '@/components/professionalLearning/manage/DistrictReport';
import type { DistrictReport as Report } from '@/config/professionalLearningReports';

const mocks = vi.hoisted(() => ({ sheet: vi.fn(), scope: vi.fn() }));
vi.mock('@/utils/reportSheet', () => ({ createReportSheet: mocks.sheet }));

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

const REPORT: Report = {
  schoolYear: 2026,
  scope: 'district',
  hours: { total: 12.5, completions: 9, people: 4 },
  byBuilding: [
    { id: 'oms', name: 'Middle', hours: 12.5, completions: 9, people: 4 },
  ],
  byPosition: [
    { id: 'teacher', name: 'Teacher', hours: 12.5, completions: 9, people: 4 },
  ],
  topics: {
    profiles: 7,
    minGroup: 5,
    hidden: false,
    needed: [
      { id: 'reading', count: 3 },
      { id: 'suicide', count: 6 },
    ],
  },
  required: [
    {
      id: 'm1',
      title: 'Mandated reporter',
      kind: 'module',
      assigned: 6,
      finished: 4,
      byBuilding: [{ id: 'oms', name: 'Middle', assigned: 6, finished: 4 }],
      byPosition: [
        { id: 'teacher', name: 'Teacher', assigned: 6, finished: 4 },
      ],
    },
  ],
};
const load = vi.fn(() => Promise.resolve(REPORT));

describe('DistrictReport', () => {
  it('shows hours and required training as counts, opens a row and exports', async () => {
    mocks.scope.mockResolvedValue('token');
    mocks.sheet.mockResolvedValue('https://docs.google.com/spreadsheets/d/x');
    render(<DistrictReport load={load} />);
    expect((await screen.findAllByText('12.5')).length).toBeGreaterThan(0);
    expect(screen.getByText('4 of 6')).toBeTruthy();
    expect(screen.queryByText('By building')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Mandated reporter/ }));
    expect(screen.getByText('By building')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Export to Sheets' }));
    await waitFor(() => expect(mocks.sheet).toHaveBeenCalled());
    const [, name, tabs] = mocks.sheet.mock.calls[0] as [
      string,
      string,
      { title: string }[],
    ];
    expect(name).toMatch(/^District report \d{4}-\d{2}$/);
    expect(tabs.map((t) => t.title)).toEqual([
      'Summary',
      'Hours by building',
      'Hours by position',
      'Required training',
      'Required by building',
      'Required by position',
      'Mandatory topics',
    ]);
    expect(screen.getByText('Suicide prevention')).toBeTruthy();
    expect(screen.getByText('Staff with license details')).toBeTruthy();
  });

  it('hides topic counts until enough staff add licensure details', async () => {
    const few = vi.fn(() =>
      Promise.resolve({
        ...REPORT,
        topics: { profiles: 2, minGroup: 5, hidden: true, needed: [] },
      })
    );
    render(<DistrictReport load={few} />);
    expect(
      await screen.findByText(
        'Counts show once 5 staff add their license details.'
      )
    ).toBeTruthy();
  });

  it("shows a building admin only their buildings' required training", async () => {
    const own = vi.fn(() =>
      Promise.resolve({ ...REPORT, scope: 'building' as const, topics: null })
    );
    render(<DistrictReport scope="building" load={own} />);
    expect(await screen.findByText('4 of 6')).toBeTruthy();
    expect(screen.getByText('Building report')).toBeTruthy();
    expect(screen.queryByText('Completions')).toBeNull();
    expect(screen.queryByText('Mandatory topics')).toBeNull();
  });
});
