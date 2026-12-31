import {
  TOUR_ANCHORS,
  ROW_WILDCARD,
  isRowWildcardRef,
  parseTourAnchorRef,
  tourAnchorRef,
  type TourAnchorDef,
  type TourAnchorId,
} from '../shared/tour/tourAnchors';
import { TOUR_ANCHOR_KEYS } from '../shared/tour/tourAnchorKeys.generated';
import { TOUR_ANCHOR_SURFACES } from '../shared/tour/tourAnchorSurfaces.generated';
import { TOUR_SURFACES } from '../shared/tour/tourSurfaces';
import {
  innerReveal,
  revealChain,
  surfacePath,
  surfaceReaches,
} from '../shared/tour/tourAnchorRoutes';
import { SETTINGS_FIELD_LIST } from './settingsFieldList';

export interface TourAnchorEntry {
  id: string;
  label: string;
  scope: 'board' | 'widget' | 'widget type' | 'field';
  panel?: true;
  side_menu?: true;
  destructive?: true;
  persists?: true;
  sandboxed?: true;
  requires?: string;
  keys?: readonly string[];
  key_pattern?: string;
  key_hint?: string;
  row_wildcard?: true;
  row_list?: string;
  cycles?: string;
  opens_empty?: string;
  closes?: string;
  closes_path?: readonly string[];
  routes?: ReadonlyArray<{
    surface: string;
    kind: string;
    widget_type?: string;
    url?: string;
    path?: readonly string[];
    reveal?: string;
    opened_by?: readonly string[];
    needs?: readonly string[];
  }>;
}

const STAND_IN_TYPES: Readonly<Record<string, string>> = {
  'dock.item': 'clock',
};

const STAND_IN_KEYS: Readonly<Record<string, string>> = {
  'admin.announcements.delete': 'row-1',
  'gradebook.grid.cell': 'row-1-item-1',
  'help-center.guides.item': 'row-1',
  'library-shell.assigned-bulk-action': 'merge',
  'library-shell.card-side-menu': 'row-1-item-preview',
  'library-shell.secondary-action': 'row-1',
  'mini-app.session-end': 'row-1',
  'mini-app.session-rename': 'row-1',
  'mini-app.session-submissions': 'row-1',
  'quiz-editor.question-select': '1',
  'roster-groups.edit': 'group-1',
  'student-supports.accommodations-cell': 'row-0',
  'student-supports.accommodations-edit': 'row-0',
  'student-supports.log-cell': 'row-0',
  'student-supports.notes-cell': 'row-0',
  'student-supports.staff-cell': 'row-0',
  'writing-monitor.live-view': 'row-1',
};

const DEFS: Readonly<Record<string, TourAnchorDef>> = TOUR_ANCHORS;

const SCHEMA_KEYS = new Map<string, Set<string>>();
for (const { anchor } of Object.values(SETTINGS_FIELD_LIST).flat()) {
  const [id, key] = anchor.split(':');
  SCHEMA_KEYS.set(id, (SCHEMA_KEYS.get(id) ?? new Set()).add(key));
}

function keysOf(id: string): readonly string[] | undefined {
  const schema = SCHEMA_KEYS.get(id);
  return schema ? [...schema].sort() : TOUR_ANCHOR_KEYS[id];
}

function scopeOf(def: TourAnchorDef): TourAnchorEntry['scope'] {
  if (def.perField) return 'field';
  if (def.perWidgetType) return 'widget type';
  return def.perWidget ? 'widget' : 'board';
}

export function copyableRef(ref: string): string {
  const { id, widgetType, fieldKey } = parseTourAnchorRef(ref);
  const def = DEFS[id];
  const needsKey = !!def.perField && fieldKey === undefined;
  const needsType = !!(def.perField ?? def.perWidgetType) && !widgetType;
  if (!needsKey && !needsType) return ref;
  const type = widgetType ?? STAND_IN_TYPES[id] ?? 'quiz';
  if (!needsKey) return tourAnchorRef(id as TourAnchorId, type, fieldKey);
  const wildcard = `${id}:${type}#${ROW_WILDCARD}`;
  if (isRowWildcardRef(wildcard)) return wildcard;
  const key = STAND_IN_KEYS[id];
  if (!key) throw new Error(`Add a STAND_IN_KEYS entry for ${id}`);
  return `${id}:${type}#${key}`;
}

const pathStandIns: Record<string, Record<string, string>> = {};

function routesOf(id: string): NonNullable<TourAnchorEntry['routes']> {
  return (TOUR_ANCHOR_SURFACES[id] ?? []).flatMap((surface) => {
    const def = TOUR_SURFACES[surface];
    const reaches = surfaceReaches(surface);
    const { reveal, also } = innerReveal(def, id);
    const openedBy = reveal ? also : (def.alsoOpensWith ?? []);
    const write = (ref: string) => {
      const copy = copyableRef(ref);
      if (copy !== ref) (pathStandIns[surface] ??= {})[copy] = ref;
      return copy;
    };
    return (reaches.length ? reaches : [null]).map((reach) => ({
      surface,
      kind: def.kind,
      ...(def.widgetType && { widget_type: def.widgetType }),
      ...(def.url && { url: def.url }),
      ...(reach?.path && {
        path: [...reach.path, ...revealChain(def, id)].map(write),
      }),
      ...(reveal && { reveal: write(reveal) }),
      ...(openedBy.length > 0 && { opened_by: openedBy.map(write) }),
      ...(reach?.needs.length && { needs: reach.needs }),
    }));
  });
}

function entryOf([id, def]: [string, TourAnchorDef]): TourAnchorEntry {
  const keys = def.perWidgetType || def.perField ? keysOf(id) : undefined;
  const closesPath =
    def.closes && def.closes !== 'own' && surfacePath(def.closes)?.path;
  const routes = routesOf(id);
  return {
    id,
    label: def.label,
    scope: scopeOf(def),
    ...(def.panel && { panel: true }),
    ...(def.sideMenu && { side_menu: true }),
    ...(def.destructive && { destructive: true }),
    ...(def.persists && { persists: true }),
    ...(def.sandboxed && { sandboxed: true }),
    ...(def.requires && { requires: def.requires }),
    ...(keys && { keys }),
    ...(def.keyPattern && { key_pattern: def.keyPattern }),
    ...(def.keyPattern && def.keyHint && { key_hint: def.keyHint }),
    ...(def.rows && { row_wildcard: true }),
    ...(def.rowList && { row_list: def.rowList }),
    ...(def.cycles && { cycles: def.cycles }),
    ...(def.opensEmpty && { opens_empty: def.opensEmpty }),
    ...(def.closes && { closes: def.closes }),
    ...(closesPath && { closes_path: closesPath }),
    ...(routes.length > 0 && { routes }),
  };
}

export const TOUR_ANCHOR_LIST: readonly TourAnchorEntry[] =
  Object.entries(DEFS).map(entryOf);

export const TOUR_PATH_STAND_INS: Readonly<
  Record<string, Readonly<Record<string, string>>>
> = pathStandIns;
