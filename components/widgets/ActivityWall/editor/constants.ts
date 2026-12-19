import type { ActivityWallPeriod, ActivityWallSection } from '@/types';

export const DEFAULT_MAP_CENTER = { lat: 39.5, lng: -98.35, zoom: 3 };

export interface WallStructure {
  sections?: ActivityWallSection[];
  tableRows?: ActivityWallSection[];
  tableCols?: ActivityWallSection[];
  mapCenter?: { lat: number; lng: number; zoom: number };
  timePeriods?: ActivityWallPeriod[];
  timelineGroups?: ActivityWallSection[];
}
