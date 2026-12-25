import type {
  PlcGroupType,
  TeamCardId,
  TeamHeroRule,
  TeamPageId,
  TeamTypePreset,
} from '@/types';

export const TEAM_TYPE_DEFAULTS_SETTINGS_DOC = 'team_type_defaults';

const PAGE_ID_SET: Record<TeamPageId, true> = {
  dataOverview: true,
  hub: true,
  programHub: true,
  assessments: true,
  docs: true,
  resources: true,
  updates: true,
  workspace: true,
};

const CARD_ID_SET: Record<TeamCardId, true> = {
  hero: true,
  goals: true,
  nextMeeting: true,
  openItems: true,
  recentAssessments: true,
  distribution: true,
  trend: true,
  participation: true,
  masteryByTarget: true,
  quickLinks: true,
  latestUpdates: true,
  resourcesByCategory: true,
  calendar: true,
  nextTask: true,
  submissionStatus: true,
  recentDocs: true,
  newMaterials: true,
  openDecisions: true,
};

const HERO_RULE_SET: Record<TeamHeroRule, true> = {
  latestAssessment: true,
  newestPinnedUpdate: true,
  nextMeetingNote: true,
  nextRequiredTask: true,
  teamGoal: true,
  lowestTarget: true,
  newestDoc: true,
  calendar: true,
};

export const isTeamPageId = (v: unknown): v is TeamPageId =>
  typeof v === 'string' && Object.hasOwn(PAGE_ID_SET, v);
export const isTeamCardId = (v: unknown): v is TeamCardId =>
  typeof v === 'string' && Object.hasOwn(CARD_ID_SET, v);
export const isTeamHeroRule = (v: unknown): v is TeamHeroRule =>
  typeof v === 'string' && Object.hasOwn(HERO_RULE_SET, v);

export const TEAM_LANDING_CARD_CATALOG: Partial<
  Record<TeamPageId, readonly TeamCardId[]>
> = {
  dataOverview: [
    'hero',
    'goals',
    'distribution',
    'trend',
    'participation',
    'masteryByTarget',
    'recentAssessments',
    'nextMeeting',
    'openItems',
    'latestUpdates',
    'quickLinks',
    'calendar',
  ],
  hub: [
    'hero',
    'goals',
    'nextMeeting',
    'openDecisions',
    'openItems',
    'recentDocs',
    'newMaterials',
    'quickLinks',
    'latestUpdates',
    'resourcesByCategory',
    'calendar',
  ],
  programHub: [
    'hero',
    'goals',
    'nextTask',
    'submissionStatus',
    'latestUpdates',
    'calendar',
    'resourcesByCategory',
    'quickLinks',
  ],
};

export const isTeamHubPage = (id: TeamPageId): boolean =>
  TEAM_LANDING_CARD_CATALOG[id] !== undefined;

const PLC_MEETING_TEMPLATE = `## What do we want students to learn?

## How will we know if they learned it?
<!-- block:data -->

## How will we respond when some students do not learn it?
<!-- block:decision -->

## How will we extend learning for students who already know it?

## Action items
<!-- block:actionItems -->
`;

const DEPARTMENT_MEETING_TEMPLATE = `## Agenda

## Curriculum and materials

## Decisions
<!-- block:decision -->

## Action items
<!-- block:actionItems -->
`;

const MENTORING_MEETING_TEMPLATE = `## Check-in

## Goal progress

## Next steps
<!-- block:actionItems -->
`;

export const BUILT_IN_TEAM_TYPE_PRESETS: Record<PlcGroupType, TeamTypePreset> =
  {
    plc: {
      pages: [
        { id: 'dataOverview', enabled: true },
        { id: 'assessments', enabled: true },
        { id: 'docs', enabled: true },
        { id: 'resources', enabled: true },
        { id: 'updates', enabled: false },
      ],
      landing: 'dataOverview',
      cards: [
        'hero',
        'distribution',
        'trend',
        'participation',
        'masteryByTarget',
        'goals',
        'recentAssessments',
        'nextMeeting',
        'openItems',
      ],
      heroRule: 'latestAssessment',
      meetingNoteTemplate: PLC_MEETING_TEMPLATE,
    },
    department: {
      pages: [
        { id: 'hub', enabled: true },
        { id: 'docs', enabled: true },
        { id: 'assessments', enabled: true },
        { id: 'resources', enabled: true },
        { id: 'updates', enabled: false },
      ],
      landing: 'hub',
      cards: [
        'hero',
        'nextMeeting',
        'openDecisions',
        'openItems',
        'recentDocs',
        'newMaterials',
      ],
      heroRule: 'nextMeetingNote',
      meetingNoteTemplate: DEPARTMENT_MEETING_TEMPLATE,
    },
    building: {
      pages: [
        { id: 'hub', enabled: true },
        { id: 'resources', enabled: true },
        { id: 'updates', enabled: true },
        { id: 'docs', enabled: true },
      ],
      landing: 'hub',
      cards: [
        'hero',
        'quickLinks',
        'goals',
        'latestUpdates',
        'resourcesByCategory',
        'calendar',
      ],
      heroRule: 'newestPinnedUpdate',
    },
    mentoring: {
      pages: [
        { id: 'programHub', enabled: true },
        { id: 'workspace', enabled: true },
        { id: 'updates', enabled: true },
        { id: 'docs', enabled: true },
        { id: 'resources', enabled: true },
      ],
      landing: 'programHub',
      cards: [
        'hero',
        'nextTask',
        'submissionStatus',
        'latestUpdates',
        'calendar',
        'resourcesByCategory',
      ],
      heroRule: 'nextRequiredTask',
      meetingNoteTemplate: MENTORING_MEETING_TEMPLATE,
    },
  };

export const teamTypeAvailablePages = (groupType: PlcGroupType): TeamPageId[] =>
  BUILT_IN_TEAM_TYPE_PRESETS[groupType].pages.map((p) => p.id);

export const teamTypeHubPage = (groupType: PlcGroupType): TeamPageId =>
  teamTypeAvailablePages(groupType).find(isTeamHubPage) ??
  BUILT_IN_TEAM_TYPE_PRESETS[groupType].landing;
