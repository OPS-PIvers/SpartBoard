import type { ActivityWallSettings } from '@/types';

export const DEFAULT_MAP_CENTER = { lat: 39.5, lng: -98.35, zoom: 3 };

export type WallStructure = Pick<
  ActivityWallSettings,
  | 'sections'
  | 'tableRows'
  | 'tableCols'
  | 'mapCenter'
  | 'timePeriods'
  | 'timelineGroups'
>;
