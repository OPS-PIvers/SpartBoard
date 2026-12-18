import type { AuthContextType } from '@/context/AuthContextValue';
import type { ClassRoster, ConfigForWidget, WidgetType } from '@/types';

export const HARNESS_UID = 'mock-user-id';
export const userPath = (rest: string): string =>
  `users/${HARNESS_UID}/${rest}`;

export const FIXTURE_NAMES = ['empty', 'typical', 'stress'] as const;
export type FixtureName = (typeof FIXTURE_NAMES)[number];

export type HarnessAuthOverrides = Partial<
  Pick<
    AuthContextType,
    'featurePermissions' | 'selectedBuildings' | 'userGradeLevels'
  >
>;

export interface WidgetFixture<T extends WidgetType = WidgetType> {
  config: Partial<ConfigForWidget<T>>;
  customTitle?: string;
  rosters?: ClassRoster[];
  auth?: HarnessAuthOverrides;
  firestoreDocs?: Record<string, Record<string, unknown>>;
}

export type WidgetFixtureSet<T extends WidgetType = WidgetType> = Record<
  FixtureName,
  WidgetFixture<T>
>;

export const defineFixtures = <T extends WidgetType>(
  set: WidgetFixtureSet<T>
): WidgetFixtureSet<T> => set;
