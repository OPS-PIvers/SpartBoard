import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Plc, TeamHero } from '@/types';
import {
  BUILT_IN_TEAM_TYPE_PRESETS,
  TEAM_LANDING_CARD_CATALOG,
} from '@/config/teamTypePresets';
import type { ResolvedTeamLayout } from '@/utils/teamLayout';
import DataOverviewPage from './DataOverviewPage';

vi.mock('@/hooks/usePlcAggregate', () => ({ usePlcAggregate: vi.fn() }));
vi.mock('@/hooks/usePlcAssessments', () => ({ usePlcAssessments: vi.fn() }));
vi.mock('@/hooks/useLearningTargets', () => ({
  usePlcLearningTargets: vi.fn(),
}));
vi.mock('./ManageTargetsModal', () => ({ ManageTargetsModal: () => null }));
const mockModel = vi.hoisted(
  (): { featured: object | null } => ({ featured: {} })
);
vi.mock('./useDataOverview', () => ({
  useDataOverviewModel: () => ({ model: mockModel, input: {} }),
  useMeetingStrip: () => ({ nextMeeting: null, openItems: null }),
  usePlcNavigation: () => ({ allAssessments: () => undefined }),
}));
vi.mock('./teamShellActions', () => ({ useTeamShellActions: () => ({}) }));
vi.mock('./heroes', () => ({
  AssessmentHeroFromModel: ({ pinnedBy }: { pinnedBy?: string }) => (
    <div data-testid="assessment-hero">{pinnedBy}</div>
  ),
  GoalSection: ({ hero }: { hero?: boolean }) =>
    hero ? <div data-testid="goal-hero" /> : null,
  TargetHeroFromInput: ({ pinned }: { pinned?: boolean }) => (
    <div data-testid="target-hero">{pinned ? 'pinned' : 'default'}</div>
  ),
}));
vi.mock('./dataOverviewModel', async (orig) => ({
  ...(await orig<object>()),
  lowestTargetId: () => mockLowest.id,
}));
const mockLowest = vi.hoisted((): { id: string | null } => ({ id: 't1' }));
const viewProps = vi.hoisted(
  (): {
    cards?: readonly string[];
    goal?: React.ReactNode;
    onAllAssessments?: () => void;
  } => ({})
);
vi.mock('./DataOverviewView', () => ({
  DataOverviewView: (props: {
    hero: React.ReactNode;
    goal: React.ReactNode;
    cards: readonly string[];
    onAllAssessments?: () => void;
  }) => {
    viewProps.cards = props.cards;
    viewProps.goal = props.goal;
    viewProps.onAllAssessments = props.onAllAssessments;
    return <div>{props.hero}</div>;
  },
}));
vi.mock('@/components/plc/teams/heroes/TeamHeroRegion', () => ({
  TeamHeroRegion: () => <div data-testid="shared-hero" />,
}));

const plc = { id: 'p1', name: 'Math', groupType: 'plc' } as unknown as Plc;
const layoutWith = (hero: TeamHero): ResolvedTeamLayout => ({
  pages: BUILT_IN_TEAM_TYPE_PRESETS.plc.pages,
  landing: 'dataOverview',
  cards: BUILT_IN_TEAM_TYPE_PRESETS.plc.cards,
  hero,
  heroRule: 'latestAssessment',
  source: 'team',
});
const pinnedBy = { uid: 'u1', name: 'Priya Shah' };

describe('DataOverviewPage hero', () => {
  it.each([
    { kind: 'doc', docId: 'd1' },
    { kind: 'note', noteId: 'n1' },
    { kind: 'update', updateId: 'x1' },
    { kind: 'calendar' },
  ] as const)('sends a pinned $kind through the shared hero', (ref) => {
    render(
      <DataOverviewPage
        plc={plc}
        layout={layoutWith({ mode: 'pinned', ref, pinnedBy })}
        isLead
      />
    );
    expect(screen.getByTestId('shared-hero')).toBeTruthy();
    expect(screen.queryByTestId('assessment-hero')).toBeNull();
  });

  it('keeps assessment, target and goal pins on its own heroes', () => {
    const { unmount } = render(
      <DataOverviewPage
        plc={plc}
        layout={layoutWith({
          mode: 'pinned',
          ref: { kind: 'assessment', assessmentId: 'a1' },
          pinnedBy,
        })}
        isLead
      />
    );
    expect(screen.getByTestId('assessment-hero').textContent).toBe(
      'Priya Shah'
    );
    unmount();
    render(
      <DataOverviewPage
        plc={plc}
        layout={layoutWith({
          mode: 'pinned',
          ref: { kind: 'goal', goalId: 'g1' },
        })}
        isLead
      />
    );
    expect(screen.getByTestId('goal-hero')).toBeTruthy();
    expect(screen.queryByTestId('shared-hero')).toBeNull();
  });

  it('draws no hero when no assessment has results yet', () => {
    mockModel.featured = null;
    const { container } = render(
      <DataOverviewPage
        plc={plc}
        layout={layoutWith({ mode: 'default' })}
        isLead
      />
    );
    expect(screen.queryByTestId('assessment-hero')).toBeNull();
    expect(container.textContent).toBe('');
    mockModel.featured = {};
  });
});

describe('DataOverviewPage team default', () => {
  const renderRule = (heroRule: ResolvedTeamLayout['heroRule']) =>
    render(
      <DataOverviewPage
        plc={plc}
        layout={{ ...layoutWith({ mode: 'default' }), heroRule }}
        isLead
      />
    );

  it('leads with the team goal, and does not list the goal twice', () => {
    renderRule('teamGoal');
    expect(screen.getByTestId('goal-hero')).toBeTruthy();
    expect(screen.queryByTestId('assessment-hero')).toBeNull();
    expect(viewProps.goal).toBeNull();
  });

  it('leads with the lowest learning target', () => {
    renderRule('lowestTarget');
    expect(screen.getByTestId('target-hero').textContent).toBe('default');
    expect(screen.queryByTestId('assessment-hero')).toBeNull();
  });

  it('falls back to the latest assessment when no target has results', () => {
    mockLowest.id = null;
    renderRule('lowestTarget');
    expect(screen.getByTestId('assessment-hero')).toBeTruthy();
    mockLowest.id = 't1';
  });

  it('keeps a team pin ahead of the default', () => {
    render(
      <DataOverviewPage
        plc={plc}
        layout={{
          ...layoutWith({
            mode: 'pinned',
            ref: { kind: 'assessment', assessmentId: 'a1' },
          }),
          heroRule: 'teamGoal',
        }}
        isLead
      />
    );
    expect(screen.getByTestId('assessment-hero')).toBeTruthy();
    expect(screen.queryByTestId('goal-hero')).toBeNull();
  });
});

describe('DataOverviewPage cards', () => {
  const offLayout: ResolvedTeamLayout = {
    ...layoutWith({ mode: 'default' }),
    pages: BUILT_IN_TEAM_TYPE_PRESETS.plc.pages.map((p) =>
      p.id === 'assessments' ? { ...p, enabled: false } : p
    ),
    cards: ['hero', 'goals'],
  };

  it('keeps every section on its own tab when PLC Home takes the cards', () => {
    render(<DataOverviewPage plc={plc} layout={offLayout} isLead />);
    expect(viewProps.cards).toEqual(
      TEAM_LANDING_CARD_CATALOG.dataOverview
    );
  });

  it('drops All assessments when the Assessments page is off', () => {
    render(<DataOverviewPage plc={plc} layout={offLayout} isLead />);
    expect(viewProps.onAllAssessments).toBeUndefined();
  });
});
