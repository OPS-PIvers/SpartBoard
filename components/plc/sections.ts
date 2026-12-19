export type PlcSectionId =
  | 'home'
  // Meeting Mode (PRD §6.2) — the guided projector surface at
  // `/plc/:id/meeting` (and `/plc/:id/meeting/:meetingId` for a saved record).
  // The second rail item as of Decision 4.5.
  | 'meeting'
  // Unified Assessments library (Decision 4.5, §6.1) — hosts the quiz +
  // video-activity surfaces under one section with a type filter.
  | 'assessments'
  // Shared learning targets the PLC tags quiz questions with.
  | 'targets'
  | 'docs'
  | 'sharedBoards'
  | 'members'
  | 'resources'
  | 'settings'
  // Team pages (TEAMS_REDESIGN T27, T31).
  | 'updates'
  // Data overview as its own tab when PLC Home is the landing page.
  | 'dataOverview'
  // Hub pages as their own tab when the team lands on another page.
  | 'hub'
  | 'programHub'
  // PLC Home as its own tab when the team lands on another page.
  | 'plcHome'
  | 'workspace';

export type PlcSectionAlias =
  | 'quizzes'
  | 'videoActivities'
  | 'sharedData'
  // To-Dos merged into Notes & Docs action items (§7.4).
  | 'todos';

export type PlcRouteSection = PlcSectionId | PlcSectionAlias;

export const PLC_SECTION_ALIASES: Readonly<
  Record<PlcSectionAlias, PlcSectionId>
> = {
  quizzes: 'assessments',
  videoActivities: 'assessments',
  sharedData: 'assessments',
  todos: 'docs',
};

export const PLC_ROUTE_SECTIONS: ReadonlySet<PlcRouteSection> =
  new Set<PlcRouteSection>([
    'home',
    'meeting',
    'assessments',
    'targets',
    'docs',
    'todos',
    'sharedBoards',
    'members',
    'resources',
    'settings',
    'updates',
    'workspace',
    'dataOverview',
    'hub',
    'programHub',
    'plcHome',
    'quizzes',
    'videoActivities',
    'sharedData',
  ]);

export function isPlcRouteSection(value: unknown): value is PlcRouteSection {
  return (
    typeof value === 'string' &&
    PLC_ROUTE_SECTIONS.has(value as PlcRouteSection)
  );
}

export function resolvePlcSection(value: PlcRouteSection): PlcSectionId {
  return (PLC_SECTION_ALIASES as Record<string, PlcSectionId | undefined>)[
    value
  ]
    ? PLC_SECTION_ALIASES[value as PlcSectionAlias]
    : (value as PlcSectionId);
}
