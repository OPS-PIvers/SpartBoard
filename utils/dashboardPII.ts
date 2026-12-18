import { Dashboard, LunchCountConfig, WidgetData } from '@/types';
import {
  classLacksSentDetails,
  getCentralDayKey,
  lacksSentDetails,
  mergeSentDetails,
  sentDetailsEntries,
} from '@/components/widgets/LunchCount/redesign/lunchCountFormat';

export const PII_WIDGET_FIELDS = [
  'firstNames', // RandomWidget, ChecklistWidget — newline-delimited name list
  'lastNames', // RandomWidget, ChecklistWidget — newline-delimited name list
  'completedNames', // ChecklistWidget — names/IDs of students who completed items
  'remainingStudents', // RandomWidget — unpicked students in current session
  'lastResult', // RandomWidget — picked name / shuffle / groups (same roster names as remainingStudents)
  'lockedNames', // RandomWidget — manually pinned names (Jigsaw/manual edit)
  'unassignedNames', // RandomWidget — names parked in the Unassigned tray
  'doneNames', // RandomWidget — names marked "done" in Shuffle mode
  'jigsawHomeGroups', // RandomWidget — Jigsaw mode home groups (RandomGroup[] with names[])
  'jigsawExpertGroups', // RandomWidget — Jigsaw mode expert groups (RandomGroup[] with names[])
  'recentGroupings', // RandomWidget — past rounds of group names for avoid recent partners
  'names', // SeatingChartWidget — custom roster name list
  'roster', // LunchCountConfig — student name array
  'customRoster', // StationsConfig — custom-mode roster name list
  'lastSubmittedDetails', // LunchCountConfig — free-text report notes that can name students
] as const;

export type PiiWidgetField =
  | (typeof PII_WIDGET_FIELDS)[number]
  | 'assignments'
  | 'savedPlans'
  | 'teams'
  | 'history';

export type DashboardPiiSupplement = Record<
  string,
  Partial<Record<PiiWidgetField, unknown>>
>;

const ROSTER_ID =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|(?=[\w-]*\d)[\w-]{16,})$/i;
const NAME_KEYED_TYPES = new Set(['stations', 'lunchCount', 'seating-chart']);
const QUIZ_TEAM_ID = /^(?:pin|uid)-/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasNameKeys = (map: unknown): boolean =>
  isRecord(map) && Object.keys(map).some((key) => !ROSTER_ID.test(key));

const hasQuizTeamHistory = (history: unknown): boolean =>
  Array.isArray(history) &&
  history.some(
    (entry: unknown) =>
      isRecord(entry) &&
      Array.isArray(entry.changes) &&
      entry.changes.some(
        (change: unknown) =>
          isRecord(change) &&
          typeof change.teamId === 'string' &&
          QUIZ_TEAM_ID.test(change.teamId)
      )
  );

export function widgetPiiKeys(
  type: string,
  config: Record<string, unknown>
): PiiWidgetField[] {
  const keys: PiiWidgetField[] = [...PII_WIDGET_FIELDS];
  const custom = config.rosterMode === 'custom';
  if (
    config.assignments !== undefined &&
    (custom || (NAME_KEYED_TYPES.has(type) && hasNameKeys(config.assignments)))
  )
    keys.push('assignments');
  if (
    type === 'seating-chart' &&
    Array.isArray(config.savedPlans) &&
    config.savedPlans.some(
      (plan: unknown) =>
        isRecord(plan) && (custom || hasNameKeys(plan.assignments))
    )
  )
    keys.push('savedPlans');
  if (type === 'scoreboard') {
    if (
      Array.isArray(config.teams) &&
      config.teams.some(
        (team: unknown) =>
          isRecord(team) &&
          typeof team.id === 'string' &&
          QUIZ_TEAM_ID.test(team.id)
      )
    )
      keys.push('teams', 'history');
    else if (hasQuizTeamHistory(config.history)) keys.push('history');
  }
  return keys;
}

export const isLegacyHiddenWordKey = (key: unknown): boolean =>
  typeof key === 'string' && key.includes('#') && !key.includes(':');

const staleLunchDetails = (config: Record<string, unknown>): boolean =>
  config.lastSubmittedDate !== getCentralDayKey();

const lunchDetailsNeedDrive = (config: Record<string, unknown>): boolean => {
  const sends = (config as Partial<LunchCountConfig>).lastSubmittedSends;
  return sentDetailsEntries(config.lastSubmittedDetails).some(
    ([key, details]) =>
      details.notes.trim() !== '' || sends?.[key]?.notesBlank !== true
  );
};

const fieldHasPii = (
  field: string,
  config: Record<string, unknown>
): boolean =>
  field === 'lastSubmittedDetails'
    ? lunchDetailsNeedDrive(config)
    : field in config && hasPiiContent(config[field]);

function hasPiiContent(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === 'string') return value.trim() !== '';
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value).length > 0;
  return true;
}

export function scrubDashboardPII(dashboard: Dashboard): Dashboard {
  return { ...dashboard, widgets: scrubWidgetsPII(dashboard.widgets) };
}

export function scrubWidgetsPII(widgets: WidgetData[]): WidgetData[] {
  return widgets.map((widget) => {
    const config = { ...(widget.config as Record<string, unknown>) };
    const keys = widgetPiiKeys(widget.type, config);
    for (const field of keys) {
      delete config[field];
    }
    if (keys.includes('teams')) config.teams = [];
    if (Array.isArray(config.hiddenResponses))
      config.hiddenResponses = config.hiddenResponses.filter(
        (key: unknown) => !isLegacyHiddenWordKey(key)
      );
    return { ...widget, config: config };
  });
}

export function extractDashboardPII(
  dashboard: Dashboard
): DashboardPiiSupplement {
  const supplement: DashboardPiiSupplement = {};

  for (const widget of dashboard.widgets) {
    const config = widget.config as Record<string, unknown>;
    const piiFields: Partial<Record<PiiWidgetField, unknown>> = {};
    let hasPii = false;

    for (const field of widgetPiiKeys(widget.type, config)) {
      if (field === 'lastSubmittedDetails' && staleLunchDetails(config))
        continue;
      if (fieldHasPii(field, config)) {
        piiFields[field] = config[field];
        hasPii = true;
      }
    }

    if (hasPii) {
      supplement[widget.id] = piiFields;
    }
  }

  return supplement;
}

export function mergeDashboardPII(
  dashboard: Dashboard,
  supplement: DashboardPiiSupplement
): Dashboard {
  return {
    ...dashboard,
    widgets: mergeWidgetsPII(dashboard.widgets, supplement),
  };
}

export type WidgetConfigOverlay = Record<string, Record<string, unknown>>;

export function mergeWidgetsPII(
  widgets: WidgetData[],
  supplement: DashboardPiiSupplement | WidgetConfigOverlay
): WidgetData[] {
  return widgets.map((widget) => {
    const piiFields = supplement[widget.id];
    if (!piiFields || Object.keys(piiFields).length === 0) return widget;
    const config = widget.config as Record<string, unknown>;
    const lunchDetails =
      'lastSubmittedDetails' in piiFields
        ? {
            lastSubmittedDetails: mergeSentDetails(
              config.lastSubmittedDetails,
              piiFields.lastSubmittedDetails
            ),
          }
        : {};
    return {
      ...widget,
      config: { ...config, ...piiFields, ...lunchDetails },
    };
  });
}

export function dashboardHasPII(
  dashboard: Dashboard,
  { includeScoreboard = true }: { includeScoreboard?: boolean } = {}
): boolean {
  for (const widget of dashboard.widgets) {
    if (!includeScoreboard && widget.type === 'scoreboard') continue;
    const config = widget.config as Record<string, unknown>;
    for (const field of widgetPiiKeys(widget.type, config)) {
      if (!includeScoreboard && field === 'lastSubmittedDetails') continue;
      if (fieldHasPii(field, config)) return true;
    }
  }
  return false;
}

export function lunchNotesBehindKey(
  server: WidgetData,
  local: WidgetData | undefined
): string | null {
  if (server.type !== 'lunchCount') return null;
  const config = server.config as LunchCountConfig;
  const localConfig = local?.config as LunchCountConfig | undefined;
  const merged: LunchCountConfig = {
    ...config,
    lastSubmittedDetails: mergeSentDetails(
      localConfig?.lastSubmittedDetails,
      config.lastSubmittedDetails,
      config.lastSubmittedSends
    ),
  };
  if (!lacksSentDetails(merged, server.id)) return null;
  const classes = (config.lastSubmittedClasses ?? [])
    .map((key) => {
      const sentAt = config.lastSubmittedSends?.[key]?.sentAt;
      return sentAt === undefined ? key : `${key}@${sentAt}`;
    })
    .join(',');
  return `${server.id}|${config.lastSubmittedDate ?? ''}|${classes}`;
}

export function lackingLunchNotesKey(dashboard: Dashboard): string | null {
  const keys = dashboard.widgets
    .map((widget) => lunchNotesBehindKey(widget, undefined))
    .filter((key): key is string => key !== null);
  return keys.length > 0 ? keys.join(';') : null;
}

export const LUNCH_NOTES_REREAD_MS = 60_000;

export interface LunchNotesRead {
  key: string;
  drivePii: Record<string, unknown>;
  readAt: number;
  complete: boolean;
}

export function lunchNotesReadFresh(
  known: LunchNotesRead | undefined,
  key: string,
  now: number
): known is LunchNotesRead {
  if (!known || known.key !== key) return false;
  return known.complete || now - known.readAt < LUNCH_NOTES_REREAD_MS;
}

export function boardLacksLunchNotes(dashboard: Dashboard): boolean {
  return dashboard.widgets.some(
    (widget) =>
      widget.type === 'lunchCount' &&
      lacksSentDetails(widget.config as LunchCountConfig, widget.id)
  );
}

export function keepDriveLunchNotes(
  dashboard: Dashboard,
  drivePii: unknown
): Dashboard {
  if (typeof drivePii !== 'object' || drivePii === null) return dashboard;
  const supplement = drivePii as Record<string, unknown>;
  return {
    ...dashboard,
    widgets: dashboard.widgets.map((widget) => {
      if (widget.type !== 'lunchCount') return widget;
      const config = widget.config as LunchCountConfig;
      const entry = supplement[widget.id];
      const fromDrive = sentDetailsEntries(
        typeof entry === 'object' && entry !== null
          ? (entry as Record<string, unknown>).lastSubmittedDetails
          : undefined
      ).filter(([key]) => classLacksSentDetails(config, widget.id, key));
      if (fromDrive.length === 0) return widget;
      return {
        ...widget,
        config: {
          ...config,
          lastSubmittedDetails: {
            ...config.lastSubmittedDetails,
            ...Object.fromEntries(fromDrive),
          },
        },
      };
    }),
  };
}
