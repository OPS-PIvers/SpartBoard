export const TOUR_SURFACE_KINDS = [
  'board',
  'dock',
  'sidebar',
  'widget',
  'settings-drawer',
  'menu',
  'modal',
  'panel',
  'editor',
  'page',
  'shared',
] as const;

export type TourSurfaceKind = (typeof TOUR_SURFACE_KINDS)[number];

export const TOUR_SURFACE_NEEDS = [
  'widget-on-stage',
  'library-item',
  'class',
  'plc',
  'admin',
  'live-session',
  'student-data',
] as const;

export type TourSurfaceNeed = (typeof TOUR_SURFACE_NEEDS)[number];

export interface TourSurfaceMount {
  opensWith: string;
  parent?: string;
}

export interface TourSurfaceDef {
  label: string;
  kind: TourSurfaceKind;
  files: readonly string[];
  opensWith?: string;
  alsoOpensWith?: readonly string[];
  mounts?: readonly TourSurfaceMount[];
  openerMissing?: string;
  parent?: string;
  needs?: readonly TourSurfaceNeed[];
  widgetType?: string;
  url?: string;
  inner?: Readonly<Record<string, string | readonly [string, ...string[]]>>;
}

export type TourSurfaceMap = Readonly<Record<string, TourSurfaceDef>>;
