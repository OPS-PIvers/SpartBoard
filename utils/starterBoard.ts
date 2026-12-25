import { DEFAULT_BOARD_BACKGROUND } from '@/config/backgrounds';
import { canonicalizeBuildingIds } from '@/config/buildings';
import {
  DEFAULT_GLOBAL_STYLE,
  isBoardTemplate,
  type AnyTemplate,
  type Dashboard,
  type DashboardTemplate,
  type GradeLevel,
} from '@/types';
import { importedConnections } from '@/utils/dashboardSanitize';
import { migrateBoardWidgets } from '@/utils/migration';

export interface StarterBoardAudience {
  buildings: readonly string[];
  gradeLevels: readonly GradeLevel[];
  isAdmin: boolean;
}

const templateScore = (
  tpl: DashboardTemplate,
  audience: StarterBoardAudience
): number | null => {
  if (!tpl.enabled) return null;
  if (tpl.accessLevel !== 'public' && !audience.isAdmin) return null;
  const targetBuildings = canonicalizeBuildingIds(tpl.targetBuildings ?? []);
  const buildings = canonicalizeBuildingIds(audience.buildings);
  const targetGrades = tpl.targetGradeLevels ?? [];
  const buildingMatch =
    targetBuildings.length > 0 &&
    targetBuildings.some((b) => buildings.includes(b));
  const gradeMatch =
    targetGrades.length > 0 &&
    targetGrades.some((g) => audience.gradeLevels.includes(g));
  if (targetBuildings.length > 0 && !buildingMatch) return null;
  if (targetGrades.length > 0 && !gradeMatch) return null;
  return (buildingMatch ? 2 : 0) + (gradeMatch ? 1 : 0);
};

export function rankStarterTemplates(
  templates: readonly AnyTemplate[],
  audience: StarterBoardAudience
): DashboardTemplate[] {
  return templates
    .filter(isBoardTemplate)
    .flatMap((tpl) => {
      const score = templateScore(tpl, audience);
      return score === null ? [] : [{ tpl, score }];
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        (b.tpl.updatedAt ?? 0) - (a.tpl.updatedAt ?? 0) ||
        a.tpl.name.localeCompare(b.tpl.name)
    )
    .map(({ tpl }) => tpl);
}

export const boardFromTemplate = (tpl: DashboardTemplate): Dashboard => ({
  id: crypto.randomUUID(),
  name: tpl.name,
  background: tpl.background ?? DEFAULT_BOARD_BACKGROUND,
  widgets: migrateBoardWidgets(tpl.widgets ?? []),
  createdAt: Date.now(),
  ...(tpl.globalStyle !== undefined && {
    globalStyle: { ...DEFAULT_GLOBAL_STYLE, ...tpl.globalStyle },
  }),
  ...importedConnections(tpl.connections),
});

export const firstBoardId = (uid: string): string => `first-board-${uid}`;

export const isUntouchedFirstBoard = (
  dashboards: readonly Dashboard[],
  uid: string
): boolean => {
  const first = dashboards.find((d) => d.id === firstBoardId(uid));
  return first !== undefined && first.widgets.length === 0;
};

export const STARTER_BOARD_PREVIEW_EVENT = 'spartboard:starter-board-preview';

export const requestStarterBoardPreview = (): void => {
  window.dispatchEvent(new Event(STARTER_BOARD_PREVIEW_EVENT));
};
