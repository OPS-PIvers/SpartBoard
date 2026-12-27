import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Plc, TeamHeroRef } from '@/types';
import type { ResolvedTeamLayout } from '@/utils/teamLayout';
import BuildingHubPage from '@/components/plc/teams/building/BuildingHubPage';
import DepartmentHubPage from '@/components/plc/teams/department/DepartmentHubPage';

vi.mock('./TeamHeroRegion', () => ({
  TeamHeroRegion: ({ layout }: { layout: ResolvedTeamLayout }) => (
    <div data-testid="pinned">{layout.hero.ref?.kind}</div>
  ),
}));
vi.mock('../updates/useTeamUpdatesData', () => ({
  useTeamUpdatesData: () => ({
    updates: [],
    myUid: 'u1',
    myAcks: {},
    onReact: vi.fn(),
  }),
}));
vi.mock('../building/quickLinks', () => ({ useQuickLinks: () => [] }));
vi.mock('../building/resourceCategories', () => ({
  useResourceCategories: () => [],
}));
vi.mock('../building/BuildingGoalsCard', () => ({
  BuildingGoalsCard: () => null,
}));
vi.mock('../department/useDepartmentHubData', () => ({
  useDepartmentHubData: () => ({
    modals: null,
    view: {
      isLead: true,
      cards: { hero: true },
      hero: {
        title: 'Next meeting',
        meta: '',
        pinned: false,
        body: 'note body',
      },
      nextMeeting: null,
      decisions: [],
      items: [],
      recentDocs: [],
      materials: [],
      onOpenNotes: vi.fn(),
      onOpenResources: vi.fn(),
    },
  }),
}));

const layoutFor = (ref: TeamHeroRef) =>
  ({
    hero: { mode: 'pinned', ref },
    cards: ['hero'],
    pages: [],
  }) as unknown as ResolvedTeamLayout;
const plc = { id: 'p1', name: 'Team' } as Plc;

describe('items pinned to a team hub', () => {
  it.each<TeamHeroRef>([
    { kind: 'goal', goalId: 'g' },
    { kind: 'target', targetId: 't' },
    { kind: 'assessment', assessmentId: 'a' },
    { kind: 'doc', docId: 'd' },
    { kind: 'note', noteId: 'n' },
  ])('a building hub shows a pinned $kind', (ref) => {
    render(<BuildingHubPage plc={plc} layout={layoutFor(ref)} isLead />);
    expect(screen.getByTestId('pinned').textContent).toBe(ref.kind);
  });

  it.each<TeamHeroRef>([
    { kind: 'goal', goalId: 'g' },
    { kind: 'target', targetId: 't' },
    { kind: 'assessment', assessmentId: 'a' },
    { kind: 'calendar' },
  ])('a department hub shows a pinned $kind instead of the note', (ref) => {
    render(<DepartmentHubPage plc={plc} layout={layoutFor(ref)} isLead />);
    expect(screen.getByTestId('pinned').textContent).toBe(ref.kind);
    expect(screen.queryByText('note body')).toBeNull();
  });
});
