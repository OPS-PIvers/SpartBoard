import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  TOUR_ANCHORS,
  ROW_WILDCARD,
  isRowWildcardRef,
  parseTourAnchorRef,
  tourAnchorRef,
  type TourAnchorDef,
  type TourAnchorId,
} from '@/config/tourAnchors';
import {
  TOUR_ANCHOR_LIST,
  TOUR_PATH_STAND_INS,
} from '@/functions/src/mcp/tourAnchorList';
import { TOUR_SURFACES } from '@/config/tourSurfaces';
import { TOUR_ANCHOR_SURFACES } from '@/config/tourAnchorSurfaces.generated';
import {
  innerReveal,
  revealChain,
  surfacePath,
  surfaceReaches,
} from '@/config/tourAnchorRoutes';
import { anchorKeys } from './helpers/tourAnchorSources';
import { writeGenerated } from './helpers/writeGenerated';
import { WIDGET_TYPE_LIST } from '@/functions/src/mcp/widgetTypeList';
import { TOOLS } from '@/config/tools';
import { WIDGET_SETTINGS_SCHEMAS } from '@/components/widgets/WidgetRegistry';
import { SETTINGS_FIELD_LIST } from '@/functions/src/mcp/settingsFieldList';
import { resolveStyleFields } from '@/components/settings/schema/styleKeys';
import type {
  Field,
  WidgetSettingsSchema,
} from '@/components/settings/schema/types';

const FILE = resolve(process.cwd(), 'functions/src/mcp/tourAnchorList.ts');

function expected() {
  return Object.entries(TOUR_ANCHORS as Record<string, TourAnchorDef>).map(
    ([id, def]) => ({
      id,
      label: def.label,
      scope: def.perField
        ? 'field'
        : def.perWidgetType
          ? 'widget type'
          : def.perWidget
            ? 'widget'
            : 'board',
      ...(def.panel ? { panel: true } : {}),
      ...(def.sideMenu ? { side_menu: true } : {}),
      ...(def.destructive ? { destructive: true } : {}),
      ...(def.persists ? { persists: true } : {}),
      ...(def.sandboxed ? { sandboxed: true } : {}),
      ...(def.requires ? { requires: def.requires } : {}),
      ...keysOf(id, def),
      ...(def.keyPattern
        ? {
            key_pattern: def.keyPattern,
            ...(def.keyHint ? { key_hint: def.keyHint } : {}),
          }
        : {}),
      ...(def.rows ? { row_wildcard: true } : {}),
      ...(def.rowList ? { row_list: def.rowList } : {}),
      ...(def.cycles ? { cycles: def.cycles } : {}),
      ...(def.opensEmpty ? { opens_empty: def.opensEmpty } : {}),
      ...closesOf(def),
      ...routesOf(id),
    })
  );
}

const SCANNED_KEYS = anchorKeys();
const SCHEMA_KEYS = new Map<string, string[]>();
for (const fields of Object.values(SETTINGS_FIELD_LIST))
  for (const { anchor } of fields) {
    const [id, key] = [anchor.split(':')[0], anchor.split(':')[1]];
    SCHEMA_KEYS.set(id, [...(SCHEMA_KEYS.get(id) ?? []), key]);
  }

function keysOf(id: string, def: TourAnchorDef) {
  if (!def.perWidgetType && !def.perField) return {};
  const schema = SCHEMA_KEYS.get(id);
  if (schema) return { keys: [...new Set(schema)].sort() };
  const scanned = SCANNED_KEYS.get(id);
  return scanned?.complete && scanned.keys.length ? { keys: scanned.keys } : {};
}

function closesOf(def: TourAnchorDef) {
  if (!def.closes) return {};
  const reach = def.closes === 'own' ? null : surfacePath(def.closes);
  return { closes: def.closes, ...(reach ? { closes_path: reach.path } : {}) };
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

const PATH_STAND_INS: Record<string, Record<string, string>> = {};
const WRITTEN_REFS: Record<string, Set<string>> = {};

function copyableRef(ref: string): string {
  const { id, widgetType, fieldKey } = parseTourAnchorRef(ref);
  const def = (TOUR_ANCHORS as Record<string, TourAnchorDef>)[id];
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

function copyable(surface: string, ref: string) {
  const copy = copyableRef(ref);
  (WRITTEN_REFS[surface] ??= new Set()).add(ref);
  if (copy !== ref) (PATH_STAND_INS[surface] ??= {})[copy] = ref;
  return copy;
}

function routesOf(id: string) {
  const routes = (TOUR_ANCHOR_SURFACES[id] ?? []).flatMap((surface) => {
    const def = TOUR_SURFACES[surface];
    const reaches = surfaceReaches(surface);
    const { reveal: inner, also } = innerReveal(def, id);
    const write = (ref: string) => copyable(surface, ref);
    const openedBy = inner ? also : (def.alsoOpensWith ?? []);
    return (reaches.length ? reaches : [null]).map((reach) => ({
      surface,
      kind: def.kind,
      ...(def.widgetType ? { widget_type: def.widgetType } : {}),
      ...(def.url ? { url: def.url } : {}),
      ...(reach?.path
        ? { path: [...reach.path, ...revealChain(def, id)].map(write) }
        : {}),
      ...(inner ? { reveal: write(inner) } : {}),
      ...(openedBy.length ? { opened_by: openedBy.map(write) } : {}),
      ...(reach?.needs.length ? { needs: reach.needs } : {}),
    }));
  });
  return routes.length ? { routes } : {};
}

describe('connector tour anchor list', () => {
  it('matches config/tourAnchors.ts (UPDATE_TOUR_ANCHOR_LIST=1 rewrites it)', async () => {
    const list = expected();
    if (process.env.UPDATE_TOUR_ANCHOR_LIST) {
      await writeGenerated(
        FILE,
        `// Generated from config/tourAnchors.ts by tests/mcpTourAnchorList.test.ts; rerun it with UPDATE_TOUR_ANCHOR_LIST=1.\nexport interface TourAnchorEntry {\n  id: string;\n  label: string;\n  scope: 'board' | 'widget' | 'widget type' | 'field';\n  panel?: true;\n  side_menu?: true;\n  destructive?: true;\n  persists?: true;\n  sandboxed?: true;\n  requires?: string;\n  keys?: readonly string[];\n  key_pattern?: string;\n  key_hint?: string;\n  row_wildcard?: true;\n  row_list?: string;\n  cycles?: string;\n  opens_empty?: string;\n  closes?: string;\n  closes_path?: readonly string[];\n  routes?: ReadonlyArray<{\n    surface: string;\n    kind: string;\n    widget_type?: string;\n    url?: string;\n    path?: readonly string[];\n    reveal?: string;\n    opened_by?: readonly string[];\n    needs?: readonly string[];\n  }>;\n}\n\nexport const TOUR_ANCHOR_LIST = JSON.parse(String.raw\`${JSON.stringify(list, null, 2)}\`) as readonly TourAnchorEntry[];\n\nexport const TOUR_PATH_STAND_INS: Readonly<\n  Record<string, Readonly<Record<string, string>>>\n> = ${JSON.stringify(PATH_STAND_INS, null, 2)};\n`
      );
      return;
    }
    expect(TOUR_ANCHOR_LIST).toEqual(list);
    expect(TOUR_PATH_STAND_INS).toEqual(PATH_STAND_INS);
  });

  it('never writes a stand-in that a surface also uses as a real step', () => {
    expected();
    const clashes = Object.entries(PATH_STAND_INS).flatMap(([surface, refs]) =>
      Object.keys(refs)
        .filter((copy) => WRITTEN_REFS[surface].has(copy))
        .map((copy) => `${surface} ${copy}`)
    );
    expect(clashes).toEqual([]);
  });

  it('names a real surface in every closes', () => {
    const bad = Object.entries(
      TOUR_ANCHORS as Record<string, TourAnchorDef>
    ).filter(
      ([, def]) =>
        def.closes && def.closes !== 'own' && !TOUR_SURFACES[def.closes]
    );
    expect(bad.map(([id]) => id)).toEqual([]);
  });
});

const TYPES_FILE = resolve(
  process.cwd(),
  'functions/src/mcp/widgetTypeList.ts'
);
const INTERNAL_TOOLS = new Set(['record', 'magic', 'remote']);

describe('connector widget type list', () => {
  it('matches config/tools.ts (UPDATE_TOUR_ANCHOR_LIST=1 rewrites it)', async () => {
    const types = TOOLS.map((t) => String(t.type)).filter(
      (t) => !INTERNAL_TOOLS.has(t)
    );
    if (process.env.UPDATE_TOUR_ANCHOR_LIST) {
      await writeGenerated(
        TYPES_FILE,
        `// Generated from config/tools.ts by tests/mcpTourAnchorList.test.ts; rerun it with UPDATE_TOUR_ANCHOR_LIST=1.\nexport const WIDGET_TYPE_LIST: readonly string[] = ${JSON.stringify(types, null, 2)};\n`
      );
      return;
    }
    expect(WIDGET_TYPE_LIST).toEqual(types);
  });
});

const FIELDS_FILE = resolve(
  process.cwd(),
  'functions/src/mcp/settingsFieldList.ts'
);

const EN = JSON.parse(
  readFileSync(resolve(process.cwd(), 'locales/en.json'), 'utf8')
) as Record<string, unknown>;

const lookup = (path: string): string | undefined => {
  const hit = path
    .split('.')
    .reduce<unknown>(
      (node, key) =>
        node && typeof node === 'object'
          ? (node as Record<string, unknown>)[key]
          : undefined,
      EN
    );
  return typeof hit === 'string' ? hit : undefined;
};

const englishLabel = (type: string, leaf: string) =>
  lookup(`widgetSettings.${type}.${leaf}`) ??
  lookup(`widgetSettings.common.${leaf}`) ??
  leaf;

function fieldAnchors(type: string, schema: WidgetSettingsSchema) {
  const out = new Map<string, { label: string; kind?: string }>();
  const add = (anchor: string, label: string, kind?: string) => {
    if (!out.has(anchor)) out.set(anchor, { label, ...(kind ? { kind } : {}) });
  };
  const addField = (field: Field) => {
    const label = englishLabel(type, field.label);
    const id = field.type === 'toggle' ? 'settings.toggle' : 'settings.field';
    const kind =
      field.type === 'partnerWidget' ? field.control.type : field.type;
    add(`${id}:${type}#${field.key}`, label, kind);
    if (field.type === 'partnerWidget') addField(field.control);
  };
  for (const group of schema.groups) {
    add(
      `settings.group:${type}#${group.id}`,
      englishLabel(type, group.title ?? `group.${group.id}`)
    );
    group.fields.forEach((field) => addField(field));
  }
  resolveStyleFields(schema.styleKeys).forEach((field) => addField(field));
  return [...out].map(([anchor, rest]) => ({ anchor, ...rest }));
}

describe('connector settings field list', () => {
  it('matches the settings schemas (UPDATE_TOUR_ANCHOR_LIST=1 rewrites it)', async () => {
    const list: Record<
      string,
      Array<{ anchor: string; label: string; kind?: string }>
    > = {};
    for (const [type, load] of Object.entries(WIDGET_SETTINGS_SCHEMAS)) {
      if (!load) continue;
      list[type] = fieldAnchors(type, await load());
    }
    if (process.env.UPDATE_TOUR_ANCHOR_LIST) {
      await writeGenerated(
        FIELDS_FILE,
        `// Generated from the widget settings schemas by tests/mcpTourAnchorList.test.ts; rerun it with UPDATE_TOUR_ANCHOR_LIST=1.\nexport const SETTINGS_FIELD_LIST: Readonly<\n  Record<string, ReadonlyArray<{ anchor: string; label: string; kind?: string }>>\n> = ${JSON.stringify(list, null, 2)};\n`
      );
      return;
    }
    expect(SETTINGS_FIELD_LIST).toEqual(list);
  }, 60_000);
});

describe('tour anchor key patterns and cycle buttons', () => {
  const defs = Object.entries(TOUR_ANCHORS as Record<string, TourAnchorDef>);

  it('gives a key pattern only to per-type or per-field anchors, and every literal key matches it', () => {
    for (const [id, def] of defs) {
      if (!def.keyPattern) continue;
      expect(def.perField ?? def.perWidgetType, id).toBeTruthy();
      expect(def.keyHint, id).toBeTruthy();
      const pattern = new RegExp(`^(?:${def.keyPattern})$`);
      for (const key of SCANNED_KEYS.get(id)?.keys ?? [])
        expect(pattern.test(key), `${id} ${key}`).toBe(true);
    }
  });

  it('gives row-* only to per-field lists that are not destructive', () => {
    for (const [id, def] of defs) {
      if (!def.rows) continue;
      expect(def.perField, id).toBe(true);
      expect(def.destructive, id).toBeUndefined();
    }
  });

  it('points each cycle button at a registered choice control', () => {
    const fieldRefs = new Set(
      Object.values(SETTINGS_FIELD_LIST).flatMap((fields) =>
        fields.map((f) => f.anchor)
      )
    );
    for (const [id, def] of defs) {
      if (!def.cycles) continue;
      const target = def.cycles.split(':')[0];
      expect(TOUR_ANCHORS, id).toHaveProperty([target]);
      if (target === 'settings.field')
        expect(fieldRefs.has(def.cycles), `${id} → ${def.cycles}`).toBe(true);
    }
  });
});
