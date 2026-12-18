import type { PlcTeamLayout, TeamPageId } from '@/types';
import type { PlcSectionId } from '@/components/plc/sections';

export type TeamOffRailSection = 'members' | 'settings' | 'meeting' | 'targets';

export type TeamRoute =
  | { kind: 'page'; page: TeamPageId }
  | { kind: 'section'; section: TeamOffRailSection }
  // PLC Home: a Data overview landing opens on it.
  | { kind: 'plcHome' };

export function teamUsesPlcHome(layout: Pick<PlcTeamLayout, 'pages'>): boolean {
  return layout.pages.some((p) => p.id === 'dataOverview');
}

export function plcHomeSection(
  layout: Pick<PlcTeamLayout, 'landing'>
): PlcSectionId {
  return layout.landing === 'dataOverview' ? 'home' : 'plcHome';
}

export function teamPageSection(
  id: TeamPageId,
  landing: TeamPageId,
  plcHome = false
): PlcSectionId {
  if (plcHome && id === 'dataOverview') return 'dataOverview';
  return id === landing ? 'home' : id;
}

const PAGE_OF_SECTION: Partial<Record<PlcSectionId, TeamPageId>> = {
  assessments: 'assessments',
  docs: 'docs',
  resources: 'resources',
  updates: 'updates',
  workspace: 'workspace',
  dataOverview: 'dataOverview',
  hub: 'hub',
  programHub: 'programHub',
  sharedBoards: 'resources',
};

export function resolveTeamRoute(
  section: PlcSectionId,
  layout: Pick<PlcTeamLayout, 'pages' | 'landing'>,
  options: { targets?: boolean; plcHome?: boolean } = {}
): { route: TeamRoute; canonical: PlcSectionId } {
  const homeLanding = !!options.plcHome && layout.landing === 'dataOverview';
  if (options.plcHome) {
    if (section === 'plcHome' || (section === 'home' && homeLanding)) {
      return { route: { kind: 'plcHome' }, canonical: plcHomeSection(layout) };
    }
    if (section === 'dataOverview') {
      return {
        route: { kind: 'page', page: 'dataOverview' },
        canonical: 'dataOverview',
      };
    }
  }
  if (
    section === 'members' ||
    section === 'settings' ||
    section === 'meeting' ||
    (section === 'targets' && options.targets)
  ) {
    return { route: { kind: 'section', section }, canonical: section };
  }
  const page = PAGE_OF_SECTION[section];
  const enabled =
    page !== undefined &&
    (page === layout.landing ||
      layout.pages.some((p) => p.id === page && p.enabled));
  if (page && enabled) {
    return { route: { kind: 'page', page }, canonical: page };
  }
  return {
    route: homeLanding
      ? { kind: 'plcHome' }
      : { kind: 'page', page: layout.landing },
    canonical: 'home',
  };
}
