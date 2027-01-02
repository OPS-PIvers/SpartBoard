import type * as admin from '../firebaseAdmin';
import { ToolError, type ToolContext } from './activity';
import {
  SNAP_ZONE_LAYOUTS,
  type SnapZoneLayout,
} from '../shared/boardLayout/snapZones';
import { fitProblems } from './boardFit';
import { layoutNote } from './noteText';
import { analyze } from '../shared/boardLayout/analyze';
import {
  chromeBands,
  isOffCanvas,
  normalizeScreen,
  placeInZone,
  widgetRect,
  type LayoutWidget,
  type Rect,
  type ScreenShape,
} from '../shared/boardLayout/geometry';
import { renderBoardWireframe, type WireframeImage } from './boardWireframe';
import { renderRoomPicture, type RoomPiece } from './seatingRoomPicture';
import { WIDGET_CATALOGUE } from './widgetCatalogue.gen';
import { partialWidgetSchema } from './widgetConfigValidator';
import { safeErr } from '../safeLog';
import { isRecord } from '../utils/guards';

type Doc = Record<string, unknown>;

export const MAX_BOARDS_SCANNED = 500;
export const MAX_WIDGETS_LISTED = 60;
export const MAX_WIDGETS_CHECKED = 100;
const MAX_CHECK_LINES = 30;
export const IN_USE_WINDOW_MS = 5 * 60 * 1000;

const BOARD_ID = /^[A-Za-z0-9_-]{1,128}$/;
const num = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;
const str = (value: unknown): string =>
  typeof value === 'string' ? value : '';

export const boardsPath = (uid: string) => `users/${uid}/dashboards`;

export function assertBoardId(boardId: string): void {
  if (!BOARD_ID.test(boardId))
    throw new ToolError(`Board ${boardId} was not found.`);
}

export async function readBoard(
  ctx: ToolContext,
  boardId: string
): Promise<Doc & { id: string }> {
  assertBoardId(boardId);
  const snap = await ctx.db.doc(`${boardsPath(ctx.uid)}/${boardId}`).get();
  const data = snap.data();
  if (!snap.exists || !isRecord(data))
    throw new ToolError(`Board ${boardId} was not found.`);
  return { ...data, id: boardId };
}

export const MAX_SHARED_BOARD_BYTES = 900_000;

export async function fillSlimMiniApps(
  ctx: ToolContext,
  widgets: Doc[],
  budget?: { bytes: number; onOver: () => void },
  existing?: unknown
): Promise<Doc[]> {
  const inlineByWidget = new Map<string, Doc>();
  const inlineByApp = new Map<string, Doc>();
  if (Array.isArray(existing))
    existing.filter(isRecord).forEach((w) => {
      const app = isRecord(w.config) ? w.config.activeApp : null;
      if (!isRecord(app) || typeof app.id !== 'string') return;
      if (!app.html && !isRecord(app.htmlFile)) return;
      inlineByWidget.set(str(w.id), app);
      if (!inlineByApp.has(app.id)) inlineByApp.set(app.id, app);
    });
  const slimId = (w: Doc): string | null => {
    const app = isRecord(w.config) ? w.config.activeApp : null;
    if (!isRecord(app) || app.html || app.htmlFile) return null;
    return typeof app.id === 'string' && BOARD_ID.test(app.id) ? app.id : null;
  };
  const ids = [
    ...new Set(widgets.map(slimId).filter((id): id is string => !!id)),
  ].slice(0, MAX_WIDGETS_LISTED);
  if (!ids.length) return widgets;
  const found = new Map<string, Doc>();
  let readFailed = false;
  const gone = new Set<string>();
  try {
    const snaps = await ctx.db.getAll(
      ...ids.map((id) => ctx.db.doc(`users/${ctx.uid}/miniapps/${id}`))
    );
    snaps.forEach((snap, i) => {
      const data = snap.exists ? snap.data() : undefined;
      if (!snap.exists) gone.add(ids[i]);
      found.set(ids[i], isRecord(data) ? data : {});
    });
  } catch (err) {
    console.error('[mcpServer] mini app fill failed', {
      uid: ctx.uid,
      err: safeErr(err),
    });
    readFailed = true;
  }
  const filled = widgets.map((w) => {
    const id = slimId(w);
    const libDoc = id
      ? (found.get(id) ?? (readFailed ? {} : undefined))
      : undefined;
    if (!id || !libDoc || !isRecord(w.config) || !isRecord(w.config.activeApp))
      return w;
    const libHasHtml =
      (typeof libDoc.html === 'string' && libDoc.html !== '') ||
      isRecord(libDoc.htmlFile);
    const lib = libHasHtml
      ? libDoc
      : (inlineByWidget.get(str(w.id)) ??
        inlineByApp.get(id) ??
        (readFailed ? undefined : libDoc));
    if (!lib) return w;
    const withoutFields = Object.fromEntries(
      Object.entries(w.config.activeApp).filter(
        ([key]) =>
          ![
            'collectsResults',
            'manifest',
            'submitCheck',
            'libraryOwnerUid',
          ].includes(key)
      )
    );
    const slimRest = gone.has(id) ? w.config.activeApp : withoutFields;
    const activeApp: Doc = {
      ...slimRest,
      html: typeof lib.html === 'string' ? lib.html : '',
      ...(isRecord(lib.htmlFile) ? { htmlFile: lib.htmlFile } : {}),
      ...(lib.collectsResults !== undefined
        ? { collectsResults: lib.collectsResults }
        : {}),
      ...(isRecord(lib.manifest) ? { manifest: lib.manifest } : {}),
      ...(isRecord(lib.submitCheck) ? { submitCheck: lib.submitCheck } : {}),
    };
    return { ...w, config: { ...w.config, activeApp } };
  });
  if (budget && Buffer.byteLength(JSON.stringify(filled)) > budget.bytes) {
    budget.onOver();
    return widgets;
  }
  return filled;
}

export const boardWidgets = (board: Doc): Doc[] =>
  Array.isArray(board.widgets) ? board.widgets.filter(isRecord) : [];

export const boardName = (board: Doc): string =>
  str(board.name).trim() || 'Untitled board';

const MIN_SCREEN = 320;
const MAX_SCREEN = 10000;
const screenOk = (w: number | null, h: number | null): boolean =>
  w !== null &&
  h !== null &&
  w >= MIN_SCREEN &&
  h >= MIN_SCREEN * 0.75 &&
  w <= MAX_SCREEN &&
  h <= MAX_SCREEN;

export interface BoardScreen extends ScreenShape {
  source: 'request' | 'recorded' | 'default';
}

export async function resolveBoardScreen(
  ctx: ToolContext,
  requested?: ScreenShape
): Promise<BoardScreen> {
  if (requested) return { ...normalizeScreen(requested), source: 'request' };
  try {
    const profile = await ctx.db
      .doc(`users/${ctx.uid}/userProfile/profile`)
      .get();
    const recorded: unknown = profile.data()?.boardScreen;
    if (isRecord(recorded)) {
      const w = num(recorded.w);
      const h = num(recorded.h);
      if (screenOk(w, h))
        return { w: Math.round(w!), h: Math.round(h!), source: 'recorded' };
    }
  } catch (err) {
    console.error('[mcpServer] board screen read failed', {
      uid: ctx.uid,
      err: safeErr(err),
    });
  }
  return { ...normalizeScreen(), source: 'default' };
}

export function inUseNote(board: Doc, now = Date.now()): string | null {
  const updatedAt = num(board.updatedAt);
  if (updatedAt === null) return null;
  const claudeAt = num(board.claudeEditedAt);
  if (claudeAt !== null && claudeAt >= updatedAt) return null;
  const ago = now - updatedAt;
  if (Math.abs(ago) > IN_USE_WINDOW_MS) return null;
  const minutes = Math.max(1, Math.round(ago / 60000));
  return `Changed in Spartboard ${minutes} minute${minutes === 1 ? '' : 's'} ago, so it may be on screen in class. Check with the teacher before changes students would see.`;
}

export const LIBRARY_ITEM_KEYS: Readonly<
  Record<string, { kind: string; key: string }>
> = {
  quiz: { kind: 'quiz', key: 'selectedQuizId' },
  'video-activity': { kind: 'video_activity', key: 'selectedActivityId' },
  flashcards: { kind: 'flashcard_set', key: 'presentSetId' },
  'activity-wall': { kind: 'activity_wall', key: 'activeActivityId' },
  'guided-learning': { kind: 'guided_learning', key: 'playerSetId' },
  miniApp: { kind: 'mini_app', key: 'activeApp' },
};

export function libraryItemOf(
  type: string,
  config: Doc
): { kind: string; id: string } | null {
  const ref = LIBRARY_ITEM_KEYS[type];
  if (!ref) return null;
  const value = config[ref.key];
  const id = isRecord(value) ? str(value.id) : str(value);
  return id ? { kind: ref.kind, id } : null;
}

const PII_KEYS = new Set([
  'firstNames',
  'lastNames',
  'completedNames',
  'remainingStudents',
  'lastResult',
  'lockedNames',
  'unassignedNames',
  'doneNames',
  'jigsawHomeGroups',
  'jigsawExpertGroups',
  'recentGroupings',
  'names',
  'roster',
  'customRoster',
  'lastSubmittedDetails',
  'assignments',
]);
const STUDENT_KEY =
  /student|roster|names$|assign|session|result|response|submission|attendance|classid|completed|remaining|picked|history|pin$|pins$|scores?$|votes?$|seatingrule|subshare|plcsheet|email|periodname|teachername|joincode|sharecode|owneruid|authoruid|participant/i;
export const MAX_STRING = 300;
export const MAX_ITEMS = 20;
export const MAX_DEPTH = 4;
const PRIVATE_LINK =
  /[?&](token|sig|signature|access_token|X-Goog-Signature)=/i;
const MAX_SETTINGS_CHARS = 4000;

export const hiddenKey = (key: string): boolean =>
  PII_KEYS.has(key) || STUDENT_KEY.test(key);

function summarizeValue(value: unknown, depth: number): unknown {
  if (typeof value === 'string') {
    if (value.startsWith('data:')) return '[embedded file]';
    if (PRIVATE_LINK.test(value)) return '[private link]';
    return value.length > MAX_STRING
      ? `${value.slice(0, MAX_STRING)}… (${value.length} characters)`
      : value;
  }
  if (typeof value !== 'object' || value === null) return value;
  if (depth >= MAX_DEPTH) return '[nested settings]';
  if (Array.isArray(value)) {
    const items = value
      .slice(0, MAX_ITEMS)
      .map((item) => summarizeValue(item, depth + 1));
    return value.length > MAX_ITEMS
      ? [...items, `… and ${value.length - MAX_ITEMS} more`]
      : items;
  }
  const out: Doc = {};
  for (const [key, child] of Object.entries(value)) {
    if (hiddenKey(key)) continue;
    out[key] = summarizeValue(child, depth + 1);
  }
  return out;
}

export function shownInFull(value: unknown, depth = 1): boolean {
  if (typeof value === 'string')
    return (
      depth <= 1 ||
      (!value.startsWith('data:') &&
        !PRIVATE_LINK.test(value) &&
        value.length <= MAX_STRING)
    );
  if (typeof value !== 'object' || value === null) return true;
  if (depth >= MAX_DEPTH) return false;
  if (Array.isArray(value))
    return (
      value.length <= MAX_ITEMS &&
      value.every((item) => shownInFull(item, depth + 1))
    );
  return Object.entries(value).every(
    ([key, child]) => hiddenKey(key) || shownInFull(child, depth + 1)
  );
}

function redactStudentFields(type: string, config: Doc): Doc {
  if (type !== 'scoreboard' || !Array.isArray(config.teams)) return config;
  if (str(config.liveQuizWidgetId)) {
    const rest = { ...config };
    delete rest.teams;
    return rest;
  }
  return {
    ...config,
    teams: config.teams
      // A quiz-built team (Send to Scoreboard, or an ended live sync) is one student: `pin-`/`uid-` id, their name.
      .filter(
        (team: unknown) =>
          !(isRecord(team) && /^(?:pin|uid)-/.test(str(team.id)))
      )
      .map((team: unknown) =>
        isRecord(team) &&
        (Array.isArray(team.memberStudentIds) || str(team.linkedRosterGroupId))
          ? { ...team, name: '[class group]' }
          : team
      ),
  };
}

export function summarizeSettings(type: string, raw: unknown): Doc {
  if (!isRecord(raw)) return {};
  const config = redactStudentFields(type, raw);
  const schema = partialWidgetSchema(type);
  const props = isRecord(schema?.properties) ? schema.properties : null;
  const itemKey = LIBRARY_ITEM_KEYS[type]?.key;
  const out: Doc = {};
  for (const [key, value] of Object.entries(config)) {
    if (!props || !Object.hasOwn(props, key) || hiddenKey(key)) continue;
    if (key === itemKey && isRecord(value)) continue;
    if (value === undefined || value === null || value === '') continue;
    out[key] = summarizeValue(value, 1);
  }
  const text = JSON.stringify(out);
  if (text.length <= MAX_SETTINGS_CHARS) return out;
  return {
    settings_too_large_to_show: true,
    setting_names: Object.keys(out),
  };
}

const ZONE_TOLERANCE_PX = 6;
const TIDY_LAYOUTS: readonly SnapZoneLayout[] = [
  {
    id: 'full',
    nameKey: 'full',
    zones: [{ id: 'full', x: 0, y: 0, w: 1, h: 1 }],
  },
  ...SNAP_ZONE_LAYOUTS,
];

export function zoneOf(
  rect: Rect,
  screen: ScreenShape
): { layout_id: string; zone_id: string } | null {
  const near = (a: number, b: number) => Math.abs(a - b) <= ZONE_TOLERANCE_PX;
  for (const layout of TIDY_LAYOUTS)
    for (const zone of layout.zones) {
      const z = placeInZone(zone, screen);
      if (
        near(z.x, rect.x) &&
        near(z.y, rect.y) &&
        near(z.x + z.w, rect.x + rect.w) &&
        near(z.y + z.h, rect.y + rect.h)
      )
        return { layout_id: layout.id, zone_id: zone.id };
    }
  return null;
}

export const widgetTypeName = (type: string): string =>
  WIDGET_CATALOGUE[type]?.name ?? type;

export function widgetLabel(widget: Doc): string {
  const title = str(widget.customTitle).trim();
  const name = widgetTypeName(str(widget.type));
  return title ? `${title} (${name})` : name;
}

const GEOMETRY = [
  'x',
  'y',
  'w',
  'h',
  'xProp',
  'yProp',
  'wProp',
  'hProp',
] as const;
const FLAGS = ['minimized', 'maximized', 'isLocked', 'isPinned'] as const;

export const layoutWidget = (widget: Doc, index: number): LayoutWidget => {
  const out: LayoutWidget = {
    id: str(widget.id) || `widget-${index + 1}`,
    type: str(widget.type),
  };
  for (const key of GEOMETRY) {
    const value = num(widget[key]);
    if (value !== null) out[key] = value;
  }
  for (const key of FLAGS) if (widget[key] === true) out[key] = true;
  return out;
};

const BAND_LABELS: Readonly<Record<string, string>> = {
  'app-buttons': 'App buttons',
  dock: 'Dock',
  'board-buttons-left': 'Board buttons',
  'board-buttons-right': 'Board buttons',
};

const px = (r: Rect) => ({
  x: Math.round(r.x),
  y: Math.round(r.y),
  w: Math.round(r.w),
  h: Math.round(r.h),
});

export interface BoardPicture {
  widgets: Doc[];
  layout_check: string[];
  wireframe: WireframeImage;
  widgets_not_listed: number;
  rooms: Buffer[];
}

const MAX_ROOM_PICTURES = 2;

export function describeBoard(
  board: Doc,
  screen: ScreenShape,
  checkFit = false
): BoardPicture {
  const raw = boardWidgets(board);
  const layout = raw.map(layoutWidget);
  const labels = new Map<string, string>();
  for (const [i, w] of layout.entries())
    if (!labels.has(w.id)) labels.set(w.id, widgetLabel(raw[i]));
  const widgets = raw.slice(0, MAX_WIDGETS_LISTED).map((widget, i) => {
    const type = str(widget.type);
    const config = isRecord(widget.config) ? widget.config : {};
    const rect = isOffCanvas(layout[i]) ? null : widgetRect(layout[i], screen);
    const item = libraryItemOf(type, config);
    const flags = [
      widget.minimized === true ? 'minimized' : null,
      widget.maximized === true ? 'full screen' : null,
      widget.isLocked === true ? 'locked' : null,
      widget.isPinned === true ? 'pinned' : null,
    ].filter((f): f is string => f !== null);
    return {
      widget_id: layout[i].id,
      type,
      name: widgetTypeName(type),
      ...(str(widget.customTitle).trim()
        ? { title: str(widget.customTitle).trim() }
        : {}),
      position: rect ? px(rect) : null,
      zone: rect ? zoneOf(rect, screen) : null,
      ...(flags.length > 0 ? { state: flags } : {}),
      ...(item ? { library_item: item } : {}),
      settings: summarizeSettings(type, config),
    };
  });

  const { gaps, overlaps, chromeCollisions } = analyze(
    layout.slice(0, MAX_WIDGETS_CHECKED),
    screen
  );
  const name = (id: string) => labels.get(id) ?? id;
  const shown = layout.flatMap((w, i) => {
    const rect = isOffCanvas(w) ? null : widgetRect(w, screen);
    return rect
      ? [
          {
            rect,
            type: str(raw[i].type),
            label: widgetLabel(raw[i]),
            config: raw[i].config,
          },
        ]
      : [];
  });
  const check: string[] = checkFit
    ? shown
        .slice(0, MAX_WIDGETS_CHECKED)
        .flatMap((widget) => fitProblems(widget, screen))
    : [];
  for (const o of overlaps) check.push(`${name(o.a)} overlaps ${name(o.b)}.`);
  for (const c of chromeCollisions) {
    if (c.kind === 'off-screen')
      check.push(`${name(c.widgetId)} runs off the screen.`);
    else if (c.kind === 'drawer')
      check.push(
        `${name(c.widgetId)}: its ${c.side} drawer would open under the app's buttons or off the screen.`
      );
    else
      check.push(
        `${name(c.widgetId)} sits under the ${(BAND_LABELS[c.kind] ?? c.kind).toLowerCase()}.`
      );
  }
  for (const g of gaps)
    check.push(
      `Empty space of about ${Math.round(g.share * 100)}% of the board at x ${Math.round(g.x)}, y ${Math.round(g.y)} (${Math.round(g.w)}×${Math.round(g.h)}).`
    );
  if (check.length > MAX_CHECK_LINES) {
    const more = check.length - MAX_CHECK_LINES;
    check.splice(MAX_CHECK_LINES, more, `…and ${more} more layout problems.`);
  }
  if (layout.length > MAX_WIDGETS_CHECKED)
    check.push(
      `Only the first ${MAX_WIDGETS_CHECKED} of ${layout.length} widgets were checked; the board has far more than the 20 it should.`
    );
  if (check.length === 0)
    check.push(
      raw.length === 0
        ? 'The board is empty.'
        : 'No overlaps, nothing under the app buttons or dock, and no large empty space.'
    );

  const wireframe = renderBoardWireframe({
    name: boardName(board),
    screen,
    rects: shown.map(({ rect, type, label, config }) => ({
      ...rect,
      label,
      note: checkFit && type === 'text' ? layoutNote(config, rect) : null,
    })),
    bands: chromeBands(screen).map((band) => ({
      ...band,
      label: BAND_LABELS[band.id] ?? band.id,
    })),
  });

  const rooms: Buffer[] = [];
  for (const widget of raw) {
    if (rooms.length >= MAX_ROOM_PICTURES) break;
    const config = isRecord(widget.config) ? widget.config : {};
    const room = config.room;
    if (
      str(widget.type) !== 'seating-chart' ||
      !isRecord(room) ||
      !Array.isArray(config.furniture) ||
      config.furniture.length === 0
    )
      continue;
    const picture = renderRoomPicture({
      name: widgetLabel(widget),
      room: { w: Number(room.w), h: Number(room.h) },
      front: str(config.frontSide) || 'top',
      furniture: config.furniture.filter(isRecord) as unknown as RoomPiece[],
    });
    rooms.push(picture.png);
    for (const line of picture.check)
      check.push(`${widgetLabel(widget)}: ${line}`);
  }

  return {
    widgets,
    layout_check: check,
    wireframe,
    widgets_not_listed: Math.max(0, raw.length - MAX_WIDGETS_LISTED),
    rooms,
  };
}

export interface CollectionRow {
  id: string;
  name: string;
  parentId: string | null;
}

export async function loadCollections(
  db: admin.firestore.Firestore,
  uid: string
): Promise<Map<string, CollectionRow>> {
  const snap = await db
    .collection(`users/${uid}/collections`)
    .limit(MAX_BOARDS_SCANNED)
    .get();
  return new Map(
    snap.docs.map((d) => {
      const data = d.data();
      return [
        d.id,
        {
          id: d.id,
          name: str(data.name).trim() || 'Untitled collection',
          parentId: str(data.parentCollectionId) || null,
        },
      ];
    })
  );
}

export function collectionPath(
  id: string | null,
  rows: Map<string, CollectionRow>
): string | null {
  if (!id) return null;
  const names: string[] = [];
  const seen = new Set<string>();
  let at: string | null = id;
  while (at && !seen.has(at) && names.length < 20) {
    seen.add(at);
    const row = rows.get(at);
    if (!row) break;
    names.unshift(row.name);
    at = row.parentId;
  }
  return names.length > 0 ? names.join(' / ') : null;
}
