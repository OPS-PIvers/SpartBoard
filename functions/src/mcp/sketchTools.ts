// Admin-only Playground Sketch tools (UI_PLAYGROUND.md D7, D29, D30): list, read with the picture, draft, edit and mark Built.
import { randomUUID } from 'node:crypto';
import * as admin from '../firebaseAdmin';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  ToolError,
  logActivity,
  reserveCanvasSave,
  reserveWrite,
  snapshotRevision,
  type ToolContext,
} from './activity';
import { isAdmin } from './glTools';
import { publicOrigin } from './config';
import { sketchCanvasMeta, sketchCanvasOnlyMeta } from './apps';
import { CREATES, OVERWRITES, READ_ONLY, iso, run } from './toolKit';
import { WIDGET_TYPE_LIST } from './widgetTypeList';
import { WIDGET_FRAME_LIST } from './widgetFrameList';
import {
  COMPONENTS_COLLECTION,
  COMPONENT_FRAME_ID,
  MAX_COMPONENT_PIECES,
  MAX_NOTE_POINTERS,
  SHAPE_DIRECTIONS,
  SKETCHES_COLLECTION,
  SKETCH_SCHEMA_VERSION,
  childPieces,
  parseSavedComponent,
  parseSketch,
  type SavedComponent,
  type Sketch,
  type SketchFrame,
  type SketchPerson,
  type SketchPiece,
} from './sketchTypes';
import { capBases, frameChangesText } from './sketchChanges.gen';

export const SKETCH_TOOLS: ReadonlySet<string> = new Set([
  'list_sketches',
  'get_sketch',
  'create_sketch',
  'update_sketch',
  'mark_sketch_built',
  'open_sketch_canvas',
  'save_sketch_canvas',
  'list_sketch_components',
  'save_sketch_component',
  'add_component_to_sketch',
  'save_sketch_component_canvas',
  'delete_sketch_component',
]);

export const MAX_FRAMES = 24;
export const MAX_PIECES = 2000;
export const MAX_INSTRUCTIONS = 200;
export const MAX_TEXT = 2000;
const MAX_TITLE = 200;
// Bytes; Firestore's document cap is 1 MiB, so leave room for field names and metadata.
const MAX_SKETCH_JSON = 800_000;
/** A list cap for canvas saves, far past any real sketch; the byte cap is the real limit. */
const CANVAS_MAX_ITEMS = 20_000;

/** Matches storage.rules and utils/sketchPicture.ts MAX_PICTURE_BYTES. */
export const MAX_PICTURE_BYTES = 5 * 1024 * 1024;

/** The one Storage object a Sketch's picture lives at; must match utils/sketchPicture.ts. */
export const sketchPicturePath = (sketchId: string): string =>
  `${SKETCHES_COLLECTION}/${sketchId}/picture.png`;

const SKETCH_ID = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[A-Za-z0-9_-]+$/, 'A sketch_id from list_sketches.');
const PR_URL = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/;
// Real classes only (D19): no arbitrary [..] values or raw colours.
const TOKEN_CLASS = /^[a-z0-9:/._-]+$/;
// Values Unpack measured from a real widget: one bracketed value, never a URL or a second declaration.
const MEASURED_CLASS = /^[a-z][a-z-]*-\[[\w#%.,()/'"+:-]*\]$/;
const measuredClass = (c: string) =>
  MEASURED_CLASS.test(c) && !/url\(|image-set\(|expression\(|;/i.test(c);
const measuredClasses = (v: string) =>
  v.trim() !== '' &&
  v
    .trim()
    .split(/\s+/)
    .every((c) => TOKEN_CLASS.test(c) || measuredClass(c));
const tokenClasses = (v: string) =>
  v.trim() !== '' &&
  v
    .trim()
    .split(/\s+/)
    .every((c) => TOKEN_CLASS.test(c));

/** Stands in for a copied picture in get_sketch, so its data stays out of the reply; sending it back keeps the picture. */
export const PICTURE_KEPT = 'kept';
const hidePicture = (p: SketchPiece): SketchPiece =>
  p.kind === 'box' && p.picture ? { ...p, picture: PICTURE_KEPT } : p;
const keepPictures = (raw: Raw[], before: readonly SketchPiece[]): Raw[] => {
  const pictures = new Map(
    before.flatMap((p) =>
      p.kind === 'box' && p.picture ? [[p.id, p.picture] as const] : []
    )
  );
  return raw.map((p) =>
    p.picture === PICTURE_KEPT && pictures.has(String(p.id))
      ? { ...p, picture: pictures.get(String(p.id)) }
      : p
  );
};

/** The Unpack baseline stays out of get_sketch; its changes list stands in for it. */
const hideBase = (f: SketchFrame): SketchFrame => {
  if (f.content.kind !== 'widget' || !f.content.unpack?.base) return f;
  const { base: _base, ...unpack } = f.content.unpack;
  void _base;
  return { ...f, content: { ...f.content, unpack } };
};

/** An unpacked widget Frame's changes from the live widget, one line per Piece. */
const changesOf = (sketch: Sketch, f: SketchFrame) => {
  const text = frameChangesText(sketch, f);
  return text ? { changes_from_live_widget: text } : {};
};

/** Puts back the Unpack baselines a client left out, for Frames still unpacked. */
const keepBases = (raw: Raw[], before: readonly SketchFrame[]): Raw[] => {
  const bases = new Map(
    before.flatMap((f) =>
      f.content.kind === 'widget' && f.content.unpack?.base
        ? [
            [
              f.id,
              {
                base: f.content.unpack.base,
                widgetType: f.content.widgetType,
                view: f.content.view ?? null,
              },
            ] as const,
          ]
        : []
    )
  );
  return raw.map((f) => {
    const content = f.content as Raw | undefined;
    const unpack = content?.unpack as Raw | undefined;
    const was = bases.get(String(f.id));
    if (!was || !unpack || typeof unpack !== 'object' || 'base' in unpack)
      return f;
    // A base taken from another widget or view would list the wrong changes.
    if (
      content?.widgetType !== was.widgetType ||
      (content?.view ?? null) !== was.view
    )
      return f;
    const { base } = was;
    return { ...f, content: { ...content, unpack: { ...unpack, base } } };
  });
};

const ADMINS_ONLY =
  'Only SpartBoard admins can read or edit Playground sketches.';
const CONFLICT =
  'Someone saved this sketch in SpartBoard after you read it. Call get_sketch again and redo the change on the new version.';

export const SKETCH_FORMAT = [
  'A Sketch is a tree of real SpartBoard parts, not a drawing (ADR 0019).',
  'frames: [{ id, name, x, y, w, h, content, showChrome, showSettings, sizesDesignedAt: [{w,h}], fill? }]. x/y place the Frame on the canvas; w/h are its design size in pixels. fill is the Frame surface colour, or the working widget window colour: one of bg-white, bg-slate-50 to bg-slate-900, bg-brand-blue-lighter, bg-brand-blue-light, bg-brand-blue-primary, bg-brand-blue-dark, bg-brand-red, bg-emerald-100, bg-emerald-600, bg-amber-100, bg-amber-500, bg-red-100, bg-red-600, bg-pink-600, bg-teal-600, bg-orange-600, or a custom colour as bg-[#rrggbb].',
  "content is one of { kind: 'shell', shell: 'blank' | 'standard' | 'library' | 'assignment' | 'fill', assignmentView?: 'monitor' | 'live' | 'results' | 'grader', packed? } (packed true shows the Frame as a live preview where linked Pieces open other Frames, which the editor's Preview and Edit toggle sets; blank is an empty widget with no header, footer or regions, drawn from scratch with Pieces, so build exactly what the Pieces show; standard is the WidgetLayout header, content and footer; library is the 1180x700 library shell; assignment is the shared Quiz monitor, Live view, results and grader; fill is edge to edge), { kind: 'widget', widgetType, fixture: 'empty' | 'typical' | 'stress', windowW?, windowH?, unpack?, view?, toolbar?, flags? } (a working widget: the canvas and the Playground run the real widget code on sample data, so a widget Frame is the fastest true picture of a real screen. To show a widget or one of its screens, add a widget Frame. Never read the source code or redraw a widget with Pieces for this. get_sketch lists each widget's views in widget_views. windowW/windowH are the widget window's size inside the Frame; leave them and the Frame's w/h out to use the widget's own size; view names the screen it shows on sample data, such as 'library', 'assigned', 'monitor', 'results', 'grader', 'editor', 'assign' or 'student', and absent means the widget's own face; toolbar true means it shows selected with its floating toolbars; flags maps a feature id (a preview or feature switch from Admin Settings > Access) to true or false for this Frame only, so a widget shows a flag-gated layout, and absent ids keep what a teacher sees; unpack { state: 'open' | 'locked', fingerprint } means the Frame's Pieces are that widget taken apart in place (Edit in the editor; Preview packs it again), and an admin may have moved or restyled them, so build what the Pieces show; get_sketch gives such a Frame changes_from_live_widget, every Piece added, removed or changed since then with old and new values, which says exactly what to change in the real widget) or { kind: 'unpacked', widgetType, fixture }.",
  'pieces are flat: [{ id, frameId, parentId (null at the top of the Frame), order (lowest first), x, y, w, h (relative to the parent, in design pixels), kind, ... }].',
  "kind 'box' is a section or container; 'line'; 'divider'; 'text' needs text and copy ({ source: 'locale', key } for a locales/en.json key, { source: 'say-list', key } for a .claude/rules/ui-copy.md Say list entry, or { source: 'new' } for new words), and may carry runs [{ text, style? }] that spell text in order, for words in their own look such as one bold phrase in a sentence; a 'box' may carry picture, a copy of the widget's image or drawing that get_sketch shows as 'kept' (send it back as 'kept' to keep it); 'icon' needs icon (a lucide-react export name such as Trash2); 'shape' is a wireframe shape filling its box and needs shape ('ellipse' | 'triangle' | 'diamond' | 'line' | 'arrow'), with optional direction for lines and arrows ('right' | 'left' | 'down' | 'up' | 'down-right' | 'up-right' | 'down-left' | 'up-left', default right) and thickness (outline pixels, default 2); its style.bg is the fill and style.border the outline colour, and plain rectangles are boxes; 'component' needs component (a shared component from components/common such as Button, IconButton, Toggle, SegmentedControl, SearchField) and props (strings, numbers, booleans or null).",
  "Optional on every Piece: link { frameId, open: 'view' | 'menu' | 'dialog' } means clicking it opens another Frame of the same widget: view replaces the current view, menu drops down under the Piece, dialog opens centred over a dimmed view. Build each linked Frame as that view of the widget and wire the Piece to open it. Also optional: name, pins { left, right, top, bottom } (both opposite edges stretch it), layout { direction: 'row' | 'column', gap: 'gap-2', align?, justify? } to lay its children out, and style { bg, textColor, border, radius, shadow, padding, font, textSize, weight, align, case, tracking, leading, overflow, wrap, decoration, opacity, outline, fill, stroke, backdrop, turn }.",
  'Every style value is real Tailwind classes from our tokens (bg-brand-blue-primary, text-slate-700, rounded-2xl, px-3 py-1.5, text-sm, font-semibold, uppercase): no arbitrary [..] values, no hex colours. Pieces with an origin came from a real widget and may keep the arbitrary [..] values measured from it; map those to the nearest token when you build.',
  "instructions are notes for the builder, never part of the layout, in canvas coordinates: { id, kind: 'note', x, y, w, h, text, frameId?, pieceId?, pointers?: [{ x, y, frameId?, pieceId? }], color? }, a callout box whose pointers are arrows from the box to what the note is about (the tip's x, y and the Frame or Piece it lands on), or { id, kind: 'arrow', x, y, toX, toY, text?, frameId?, pieceId?, thickness?, shaft?, head?, color? }, a block arrow with text on it from tail (x, y) to tip (toX, toY); frameId and pieceId name what the tip points at; color is a bg- token, amber when unset.",
  "To replace a Piece (the admin asks to swap it for another component or look), send it back with the same id, frameId, parentId, order, x, y, w, h, name, link and pins, and change only its kind, the fields that kind needs (component and props, text, icon or shape) and its style. Keep its words: a text Piece's text becomes a button's label and back. Notes and links that point at it stay. When a box or Card becomes a Piece that holds nothing, move its children up to its parent at the spots they showed on screen, right after it in order.",
  'chosen_frame_id marks the Frame to build. Ids are any short strings you pick, unique within the Sketch.',
].join(' ');

const SITE_NOTE =
  'Each site keeps its own Sketches: use the SpartBoard connector for prod and the SpartBoard-Dev connector for dev. A pasted sketch line names its connector; otherwise use the one the admin names, and SpartBoard when they name none.';

const looseArray = (max: number) =>
  z.array(z.record(z.string(), z.unknown())).max(max);

const openUrl = (id: string) => `${publicOrigin()}/playground/${id}`;

const CANVAS_NOTE =
  'The admin sees this sketch on a canvas in the chat and can move and edit it there. Messages that start with "From the sketch canvas" come from that canvas. Call get_sketch before changing the sketch, since the admin may have edited it. Its frames and pieces are the current sketch. To add a widget screen, add a widget Frame with its view: the canvas runs the real widget on sample data.';

/** Where the canvas finds the whole stored Sketch: in the result's _meta, which the host gives the canvas and not Claude. */
export const CANVAS_SKETCH_META = 'spartboard/sketch';

/** What the sketch canvas draws: ids and the updated_at its next save must name; the Sketch itself rides in _meta. */
export const canvasView = (s: Sketch) => ({
  view: 'sketch-canvas',
  sketch_id: s.id,
  updated_at: iso(s.updatedAt),
  open_url: openUrl(s.id),
});

/** run() plus the canvas data; a failed call shows no canvas. */
async function runWithCanvas(
  name: string,
  ctx: ToolContext,
  body: () => Promise<{ result: Record<string, unknown>; sketch: Sketch }>
): Promise<CallToolResult> {
  let shown: Sketch | null = null;
  const out = await run(name, ctx, async () => {
    const made = await body();
    shown = made.sketch;
    return { ...made.result, canvas_shown: CANVAS_NOTE };
  });
  const sketch = shown as Sketch | null;
  return out.isError || !sketch
    ? out
    : {
        ...out,
        structuredContent: canvasView(sketch),
        _meta: { [CANVAS_SKETCH_META]: sketch },
      };
}

async function assertSketchAccess(ctx: ToolContext): Promise<void> {
  if (!(await isAdmin(ctx))) throw new ToolError(ADMINS_ONLY);
}

async function personOf(ctx: ToolContext): Promise<SketchPerson> {
  const name = await admin
    .auth()
    .getUser(ctx.uid)
    .then((u) => u.displayName ?? '')
    .catch(() => '');
  return { uid: ctx.uid, email: ctx.email, name: name || ctx.email };
}

const refOf = (ctx: ToolContext, id: string) =>
  ctx.db.collection(SKETCHES_COLLECTION).doc(id);

async function loadSketch(ctx: ToolContext, id: string) {
  const snap = await refOf(ctx, id).get();
  if (!snap.exists)
    throw new ToolError(
      'No sketch has that id. list_sketches lists every sketch with its sketch_id.'
    );
  return { snap, sketch: parseSketch(id, snap.data()) };
}

type Raw = Record<string, unknown>;
const idOf = (v: Raw): string => (typeof v.id === 'string' ? v.id : '');

/** Problems parseSketch would silently fix or drop; the connector refuses them so Claude fixes its input. */
export function sketchIssues(
  raw: { frames: Raw[]; pieces: Raw[]; instructions: Raw[] },
  parsed: Sketch,
  chosenFrameId?: string
): string[] {
  const issues: string[] = [];
  const kept = (list: { id: string }[]) => new Set(list.map((x) => x.id));
  const frames = kept(parsed.frames);
  const pieces = new Map(parsed.pieces.map((p) => [p.id, p]));
  const notes = kept(parsed.instructions);
  raw.frames.forEach((f, i) => {
    if (!frames.has(idOf(f)))
      issues.push(`frames[${i}] was not understood (it needs an id).`);
  });
  raw.pieces.forEach((p, i) => {
    if (!pieces.has(idOf(p)))
      issues.push(
        `pieces[${i}] was not understood: it needs an id, the frameId of a Frame in this Sketch and a kind with its fields (text and copy, icon, shape, or component and props).`
      );
  });
  raw.instructions.forEach((n, i) => {
    if (!notes.has(idOf(n)))
      issues.push(
        `instructions[${i}] was not understood: it needs an id and kind 'note' or 'arrow'.`
      );
    const pointers = n.pointers;
    if (Array.isArray(pointers) && pointers.length > MAX_NOTE_POINTERS)
      issues.push(
        `instructions[${i}] has more than ${MAX_NOTE_POINTERS} pointers.`
      );
  });
  const seen = new Set<string>();
  for (const id of [
    ...parsed.frames.map((f) => f.id),
    ...parsed.pieces.map((p) => p.id),
    ...parsed.instructions.map((n) => n.id),
  ]) {
    if (seen.has(id)) issues.push(`The id "${id}" is used more than once.`);
    seen.add(id);
  }
  for (const f of parsed.frames) {
    if (
      f.content.kind !== 'shell' &&
      !WIDGET_TYPE_LIST.includes(f.content.widgetType)
    )
      issues.push(
        `Frame "${f.id}" names an unknown widgetType "${f.content.widgetType}".`
      );
  }
  raw.frames.forEach((f) => {
    const c = f.content as Raw | undefined;
    if (c?.kind !== 'widget' || c.view === undefined || c.view === 'widget')
      return;
    const views = WIDGET_FRAME_LIST[String(c.widgetType)]?.views ?? [];
    if (typeof c.view !== 'string' || !views.includes(c.view))
      issues.push(
        views.length
          ? `Frame "${idOf(f)}" view must be one of ${views.join(', ')}, or left out for the widget itself.`
          : `Frame "${idOf(f)}" widget has no views. Leave view out.`
      );
  });
  raw.pieces.forEach((p) => {
    const piece = pieces.get(idOf(p));
    if (
      piece &&
      typeof p.parentId === 'string' &&
      p.parentId !== '' &&
      piece.parentId === null
    )
      issues.push(
        pieces.get(p.parentId)?.frameId === piece.frameId
          ? `Piece "${piece.id}" is inside itself through its parents.`
          : `Piece "${piece.id}" has a parentId that is not a Piece in the same Frame.`
      );
  });
  raw.pieces.forEach((p) => {
    const piece = pieces.get(idOf(p));
    if (piece?.kind !== 'shape') return;
    if (p.direction !== undefined && piece.direction !== p.direction)
      issues.push(
        `Piece "${piece.id}" direction must be one of ${SHAPE_DIRECTIONS.join(', ')}.`
      );
    if (
      p.direction !== undefined &&
      piece.shape !== 'line' &&
      piece.shape !== 'arrow'
    )
      issues.push(
        `Piece "${piece.id}" direction only applies to a line or arrow.`
      );
    if (p.thickness !== undefined && piece.thickness !== p.thickness)
      issues.push(
        `Piece "${piece.id}" thickness must be a whole number from 1 to 24.`
      );
  });
  raw.pieces.forEach((p) => {
    const piece = pieces.get(idOf(p));
    const open = (p.link as { open?: unknown } | null | undefined)?.open;
    if (piece?.link && open !== undefined && open !== piece.link.open)
      issues.push(
        `Piece "${piece.id}" link.open must be 'view', 'menu' or 'dialog'.`
      );
    if (piece && p.link !== undefined && p.link !== null && !piece.link)
      issues.push(
        `Piece "${piece.id}" link must name another Frame in this Sketch: { frameId, open: 'view' | 'menu' | 'dialog' }.`
      );
  });
  for (const piece of parsed.pieces) {
    // Unpacked Pieces keep the exact values measured from the real widget.
    const allowed = piece.origin ? measuredClasses : tokenClasses;
    for (const [key, value] of Object.entries(piece.style ?? {}) as [
      string,
      string,
    ][]) {
      if (!allowed(value))
        issues.push(
          `Piece "${piece.id}" style.${key} "${value}" is not made of token classes.`
        );
    }
    for (const run of piece.kind === 'text' ? (piece.runs ?? []) : []) {
      for (const [key, value] of Object.entries(run.style ?? {}) as [
        string,
        string,
      ][])
        if (!allowed(value))
          issues.push(
            `Piece "${piece.id}" run style.${key} "${value}" is not made of token classes.`
          );
    }
    if (piece.layout && !tokenClasses(piece.layout.gap))
      issues.push(`Piece "${piece.id}" layout.gap must be a gap class.`);
    if (piece.kind === 'text' && piece.text.length > MAX_TEXT)
      issues.push(
        `Piece "${piece.id}" text is longer than ${MAX_TEXT} characters.`
      );
  }
  for (const n of parsed.instructions) {
    if ((n.text ?? '').length > MAX_TEXT)
      issues.push(
        `Instruction "${n.id}" text is longer than ${MAX_TEXT} characters.`
      );
  }
  if (chosenFrameId && !frames.has(chosenFrameId))
    issues.push('chosen_frame_id is not one of the Frames.');
  return issues;
}

const windowSide = (n: unknown) =>
  typeof n === 'number' && Number.isFinite(n) && n >= 80 && n <= 4000;

/** Gives a widget Frame sent with no sizes the widget's own size; older Frames sized only by w/h keep theirs. */
export function sizeWidgetFrames(frames: Raw[]): Raw[] {
  return frames.map((f) => {
    const c = f.content as Raw | undefined;
    const size = WIDGET_FRAME_LIST[String(c?.widgetType)];
    if (
      c?.kind !== 'widget' ||
      !size ||
      f.showSettings === true ||
      typeof f.w === 'number' ||
      typeof f.h === 'number' ||
      (windowSide(c.windowW) && windowSide(c.windowH))
    )
      return f;
    const chrome = f.showChrome !== false;
    return {
      ...f,
      showChrome: chrome,
      // The Frame is the widget's window, with or without its chrome.
      w: size.w,
      h: size.h,
      sizesDesignedAt: [{ w: size.w, h: size.h }],
      content: { ...c, windowW: size.w, windowH: size.h },
    };
  });
}

/** A Sketch over the size limit gives up its change lists before anything else. */
const fitBases = (s: Sketch): Sketch =>
  Buffer.byteLength(JSON.stringify(s), 'utf8') > MAX_SKETCH_JSON
    ? { ...s, frames: capBases(s.frames, false) }
    : s;

/** Builds and checks a Sketch from connector input; throws listing every problem. */
export function buildSketch(
  id: string,
  base: Record<string, unknown>,
  raw: { frames: Raw[]; pieces: Raw[]; instructions: Raw[] },
  chosenFrameId: string | undefined
): Sketch {
  const frames = sizeWidgetFrames(raw.frames);
  const full = parseSketch(id, {
    ...base,
    frames,
    pieces: raw.pieces,
    instructions: raw.instructions,
    chosenFrameId,
  });
  const parsed = fitBases(full);
  const issues = sketchIssues({ ...raw, frames }, parsed, chosenFrameId);
  if (parsed.frames.length === 0)
    issues.push('A Sketch needs at least one Frame.');
  if (Buffer.byteLength(JSON.stringify(parsed), 'utf8') > MAX_SKETCH_JSON)
    issues.push('This Sketch is too large to save. Use fewer Pieces.');
  if (issues.length)
    throw new ToolError(
      `The sketch was not saved. Fix these and send it again:\n- ${issues.slice(0, 30).join('\n- ')}`
    );
  return parsed;
}

/** Indented one-line-per-Piece outline of a Frame, so the tree reads at a glance. */
export function frameOutline(
  pieces: readonly SketchPiece[],
  frameId: string
): string[] {
  const lines: string[] = [];
  const walk = (parentId: string | null, depth: number, seen: Set<string>) => {
    for (const p of childPieces(pieces, frameId, parentId)) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);
      const what =
        p.kind === 'text'
          ? `text "${p.text.slice(0, 60)}"${p.copy.source === 'new' ? ' (new copy)' : ` (${p.copy.source} ${p.copy.key})`}`
          : p.kind === 'icon'
            ? `icon ${p.icon}`
            : p.kind === 'component'
              ? `${p.component} ${JSON.stringify(p.props)}`
              : p.kind === 'shape'
                ? `shape ${p.shape}${p.direction ? ` ${p.direction}` : ''}${p.thickness ? ` ${p.thickness}px` : ''}`
                : p.kind;
      const layout = p.layout ? ` ${p.layout.direction} ${p.layout.gap}` : '';
      const style = Object.values(p.style ?? {}).join(' ');
      lines.push(
        `${'  '.repeat(depth)}- ${p.name ? `${p.name}: ` : ''}${what} [${p.id}] ${p.w}x${p.h}${layout}${style ? ` ${style}` : ''}${p.origin ? ` from ${p.origin.file ?? p.origin.widgetType}` : ''}${p.link ? ` opens ${p.link.frameId} as ${p.link.open}` : ''}`
      );
      walk(p.id, depth + 1, seen);
    }
  };
  walk(null, 0, new Set());
  return lines;
}

function summary(s: Sketch) {
  return {
    sketch_id: s.id,
    title: s.title,
    status: s.status,
    built_pr_url: s.builtPrUrl ?? null,
    frame_count: s.frames.length,
    piece_count: s.pieces.length,
    created_by: s.createdBy.name || s.createdBy.email,
    updated_by: s.updatedBy.name || s.updatedBy.email,
    updated_at: iso(s.updatedAt),
    open_url: openUrl(s.id),
  };
}

const LIST_SCAN = 1000;
const LIST_LIMIT = 200;
const LIST_FIELDS = [
  'title',
  'status',
  'builtPrUrl',
  'createdBy',
  'updatedBy',
  'updatedAt',
] as const;

/** A list row from only the summary fields; counts are left out so the list never loads whole Sketches. */
function listRow(id: string, data: unknown) {
  const {
    frame_count: _f,
    piece_count: _p,
    ...row
  } = summary(parseSketch(id, data));
  void _f;
  void _p;
  return row;
}

const CONTENT_FIELDS = [
  'title',
  'status',
  'builtPrUrl',
  'frames',
  'pieces',
  'instructions',
  'chosenFrameId',
] as const;

/** The stored fields a revision keeps and a restore puts back. */
function contentOf(s: Sketch): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of CONTENT_FIELDS) if (s[k] !== undefined) out[k] = s[k];
  return out;
}

/** Writes content fields, deleting optional ones the new version lacks, guarded by the read's update time. */
async function saveSketch(
  ctx: ToolContext,
  snap: admin.firestore.DocumentSnapshot,
  before: Sketch,
  next: Sketch,
  action: 'update' | 'restore',
  layoutChanged = true
) {
  const now = Date.now();
  const batch = ctx.db.batch();
  const revisionId = snapshotRevision(
    ctx,
    batch,
    {
      itemType: 'sketch',
      itemId: before.id,
      title: before.title,
      data: contentOf(before),
    },
    now
  );
  const del = admin.firestore.FieldValue.delete();
  const data: Record<string, unknown> = {
    ...contentOf(next),
    builtPrUrl: next.builtPrUrl ?? del,
    chosenFrameId: next.chosenFrameId ?? del,
    updatedBy: await personOf(ctx),
    updatedAt: now,
    // A status-only change leaves a current picture current.
    ...(!layoutChanged &&
    before.picturePath &&
    (before.pictureUpdatedAt ?? 0) >= before.updatedAt
      ? { pictureUpdatedAt: now }
      : {}),
  };
  batch.update(snap.ref, data, {
    lastUpdateTime: snap.updateTime as admin.firestore.Timestamp,
  });
  logActivity(
    ctx,
    batch,
    {
      action,
      itemType: 'sketch',
      itemId: next.id,
      title: next.title,
      revisionId,
    },
    now
  );
  try {
    await batch.commit();
  } catch (err) {
    // FAILED_PRECONDITION: the doc changed since it was read.
    if ((err as { code?: unknown }).code === 9) throw new ToolError(CONFLICT);
    throw err;
  }
  return {
    sketch_id: next.id,
    updated_at: iso(now),
    previous_version_revision_id: revisionId,
    open_url: openUrl(next.id),
  };
}

/** restore_revision for itemType 'sketch'. */
export async function restoreSketchRevision(
  ctx: ToolContext,
  rev: admin.firestore.DocumentSnapshot
) {
  await assertSketchAccess(ctx);
  const id = String(rev.get('itemId'));
  const { snap, sketch } = await loadSketch(ctx, id).catch(() => {
    throw new ToolError(
      'The sketch no longer exists in SpartBoard, so it cannot be restored.'
    );
  });
  const data = rev.get('data') as Record<string, unknown>;
  const restored = parseSketch(id, {
    ...sketch,
    builtPrUrl: undefined,
    chosenFrameId: undefined,
    ...data,
  });
  await reserveWrite(ctx);
  return saveSketch(ctx, snap, sketch, restored, 'restore');
}

async function readPicture(id: string) {
  const file = admin.storage().bucket().file(sketchPicturePath(id));
  const [exists] = await file.exists();
  if (!exists) return null;
  const [meta] = await file.getMetadata();
  if (String(meta.contentType ?? '') !== 'image/png') return null;
  if (Number(meta.size ?? 0) > MAX_PICTURE_BYTES) return null;
  const [data] = await file.download();
  return data;
}

/** Where the canvas finds the stored components: in a list result's _meta, which the host gives the canvas and not Claude. */
export const COMPONENTS_META = 'spartboard/components';
const MAX_COMPONENT_NAME = 80;
const COMPONENT_LIST_LIMIT = 200;
// Bytes; leaves room under Firestore's 1 MiB document cap.
const MAX_COMPONENT_JSON = 800_000;
const COMPONENT_ID = z
  .string()
  .min(1)
  .max(100)
  .regex(/^[A-Za-z0-9_-]+$/, 'A component_id from list_sketch_components.');

// Mirrors config/playgroundTokens.ts GAP_PX and components/playground/sketchOps.ts paddingPx, layoutRect and growToFit.
const GAP_PX: Record<string, number> = {
  'gap-0': 0,
  'gap-1': 4,
  'gap-2': 8,
  'gap-3': 12,
  'gap-4': 16,
  'gap-6': 24,
  'gap-8': 32,
};
const paddingPx = (cls: string | undefined): number => {
  const m = cls?.match(/^p-(\d+)$/);
  if (m) return Number(m[1]) * 4;
  const measured = cls?.match(/^p-\[([\d.px_]+)\]$/);
  if (!measured) return 0;
  const sides = measured[1].split('_').map((v) => Number.parseFloat(v));
  return sides.every(Number.isFinite) ? Math.min(...sides) : 0;
};

/** Where a Piece sits inside its parent: its own x/y, or its slot in a row or column. */
export function layoutRect(
  s: Sketch,
  p: SketchPiece
): { x: number; y: number; w: number; h: number } {
  const parent = p.parentId
    ? s.pieces.find((x) => x.id === p.parentId)
    : undefined;
  if (!parent?.layout) return { x: p.x, y: p.y, w: p.w, h: p.h };
  const pad = paddingPx(parent.style?.padding);
  const gap = GAP_PX[parent.layout.gap] ?? 8;
  const siblings = childPieces(s.pieces, p.frameId, parent.id);
  const row = parent.layout.direction === 'row';
  let offset = pad;
  for (const c of siblings) {
    if (c.id === p.id) break;
    offset += (row ? c.w : c.h) + gap;
  }
  const crossSpace = (row ? parent.h : parent.w) - pad * 2;
  const crossLen = row ? p.h : p.w;
  const align = parent.layout.align ?? 'start';
  const cross =
    align === 'stretch'
      ? pad
      : align === 'center'
        ? pad + (crossSpace - crossLen) / 2
        : align === 'end'
          ? pad + crossSpace - crossLen
          : pad;
  const stretchLen = align === 'stretch' ? crossSpace : crossLen;
  return row
    ? { x: offset, y: cross, w: p.w, h: stretchLen }
    : { x: cross, y: offset, w: stretchLen, h: p.h };
}

/** A saved component's top layers placed from the group's corner, or a sentence naming what is wrong. */
export function componentFromSketch(
  s: Sketch,
  pieceIds: readonly string[],
  name: string
): { name: string; w: number; h: number; pieces: SketchPiece[] } | string {
  const byId = new Map(s.pieces.map((p) => [p.id, p]));
  const roots = [...new Set(pieceIds)].map((id) => byId.get(id));
  if (roots.some((p) => !p)) return 'A piece_id is not a Piece in this sketch.';
  const picked = roots as SketchPiece[];
  if (!picked.length) return 'Send at least one piece_id.';
  const { frameId, parentId } = picked[0];
  if (picked.some((p) => p.frameId !== frameId || p.parentId !== parentId))
    return 'Send Pieces that sit side by side in one box or Frame. The layers inside them come along.';
  const ordered = [...picked].sort((a, b) => a.order - b.order);
  // In a row or column the layout places them, as the editor draws them.
  const placed = new Map(ordered.map((p) => [p.id, layoutRect(s, p)]));
  const at = (p: SketchPiece) =>
    placed.get(p.id) ?? { x: p.x, y: p.y, w: p.w, h: p.h };
  const left = Math.min(...picked.map((p) => at(p).x));
  const top = Math.min(...picked.map((p) => at(p).y));
  const right = Math.max(...picked.map((p) => at(p).x + at(p).w));
  const bottom = Math.max(...picked.map((p) => at(p).y + at(p).h));
  const keep = new Set(picked.map((p) => p.id));
  for (let grew = true; grew;) {
    grew = false;
    for (const p of s.pieces)
      if (p.parentId && keep.has(p.parentId) && !keep.has(p.id)) {
        keep.add(p.id);
        grew = true;
      }
  }
  if (keep.size > MAX_COMPONENT_PIECES)
    return `A component holds at most ${MAX_COMPONENT_PIECES} Pieces.`;
  const order = new Map(ordered.map((p, i) => [p.id, i]));
  const pieces = s.pieces
    .filter((p) => keep.has(p.id))
    .map((p): SketchPiece => {
      const { link: _link, ...rest } = p;
      void _link;
      return order.has(p.id)
        ? {
            ...rest,
            frameId: COMPONENT_FRAME_ID,
            parentId: null,
            order: order.get(p.id) ?? 0,
            x: Math.round(at(p).x - left),
            y: Math.round(at(p).y - top),
            w: Math.round(at(p).w),
            h: Math.round(at(p).h),
          }
        : { ...rest, frameId: COMPONENT_FRAME_ID };
    });
  return {
    name: name.trim().slice(0, MAX_COMPONENT_NAME) || 'Component',
    w: Math.max(1, Math.round(right - left)),
    h: Math.max(1, Math.round(bottom - top)),
    pieces,
  };
}

/** Grows a row or column box, and the boxes around it, so its children fit. */
export function growToFit(s: Sketch, boxId: string | null): Sketch {
  if (!boxId) return s;
  const box = s.pieces.find((p) => p.id === boxId);
  if (!box?.layout) return s;
  const kids = childPieces(s.pieces, box.frameId, box.id);
  const pad = paddingPx(box.style?.padding) * 2;
  const gap = (GAP_PX[box.layout.gap] ?? 8) * Math.max(0, kids.length - 1);
  const row = box.layout.direction === 'row';
  const along = kids.reduce((m, c) => m + (row ? c.w : c.h), 0) + gap + pad;
  const across = kids.reduce((m, c) => Math.max(m, row ? c.h : c.w), 0) + pad;
  const w = Math.max(box.w, Math.round(row ? along : across));
  const h = Math.max(box.h, Math.round(row ? across : along));
  if (w === box.w && h === box.h) return s;
  return growToFit(
    {
      ...s,
      pieces: s.pieces.map((p) => (p.id === box.id ? { ...p, w, h } : p)),
    },
    box.parentId
  );
}

/** New copies of a component's layers in a Frame, its corner at `at` inside the parent; mirrors components/playground/savedComponents.ts. */
export function placeComponentInSketch(
  s: Sketch,
  c: Pick<SavedComponent, 'pieces'>,
  frameId: string,
  parentId: string | null,
  at: { x: number; y: number }
): { sketch: Sketch; ids: string[] } {
  const idMap = new Map(c.pieces.map((p) => [p.id, randomUUID()]));
  const base = childPieces(s.pieces, frameId, parentId).reduce(
    (m, p) => Math.max(m, p.order + 1),
    0
  );
  const roots = childPieces(c.pieces, COMPONENT_FRAME_ID, null);
  const rootOrder = new Map(roots.map((p, i) => [p.id, base + i]));
  const copies = c.pieces.map((p): SketchPiece => {
    const isRoot = rootOrder.has(p.id);
    const parent = p.parentId ? idMap.get(p.parentId) : undefined;
    return {
      ...p,
      id: idMap.get(p.id) as string,
      frameId,
      parentId: isRoot ? parentId : (parent ?? parentId),
      x: isRoot ? Math.round(at.x + p.x) : p.x,
      y: isRoot ? Math.round(at.y + p.y) : p.y,
      order: rootOrder.get(p.id) ?? p.order,
    };
  });
  return {
    sketch: growToFit({ ...s, pieces: [...s.pieces, ...copies] }, parentId),
    ids: roots.map((p) => idMap.get(p.id) as string),
  };
}

const componentsRef = (ctx: ToolContext) =>
  ctx.db.collection(COMPONENTS_COLLECTION);

async function listComponents(ctx: ToolContext): Promise<SavedComponent[]> {
  const snap = await componentsRef(ctx)
    .orderBy('updatedAt', 'desc')
    .limit(COMPONENT_LIST_LIMIT)
    .get();
  return snap.docs.map((d) => parseSavedComponent(d.id, d.data()));
}

/** What Claude reads about a component: its size and an outline, never the copied pictures. */
const componentRow = (c: SavedComponent) => ({
  component_id: c.id,
  name: c.name,
  w: c.w,
  h: c.h,
  piece_count: c.pieces.length,
  created_by: c.createdBy.name || c.createdBy.email,
  updated_at: iso(c.updatedAt),
  outline: frameOutline(c.pieces, COMPONENT_FRAME_ID),
});

// Bytes of copied pictures the canvas list carries; past it, later components come without their pictures.
const CANVAS_PICTURE_BUDGET = 3_000_000;

/** The stored components for the canvas, keeping the reply bounded. */
export function canvasComponents(list: SavedComponent[]): SavedComponent[] {
  let used = 0;
  return list.map((c) => {
    const bytes = c.pieces.reduce(
      (n, p) => n + (p.kind === 'box' && p.picture ? p.picture.length : 0),
      0
    );
    if (used + bytes <= CANVAS_PICTURE_BUDGET) {
      used += bytes;
      return c;
    }
    return {
      ...c,
      pieces: c.pieces.map((p) => {
        if (p.kind !== 'box' || !p.picture) return p;
        const { picture: _pic, ...rest } = p;
        void _pic;
        return rest;
      }),
    };
  });
}

/** A new component doc checked for size and content; throws before any allowance is spent. */
async function checkedComponent(
  ctx: ToolContext,
  draft: { name: string; w: number; h: number; pieces: unknown[] }
): Promise<SavedComponent> {
  const now = Date.now();
  const parsed = parseSavedComponent(randomUUID(), {
    ...draft,
    createdBy: await personOf(ctx),
    createdAt: now,
    updatedAt: now,
  });
  if (!parsed.pieces.length)
    throw new ToolError('A component needs at least one Piece.');
  if (Buffer.byteLength(JSON.stringify(parsed), 'utf8') > MAX_COMPONENT_JSON)
    throw new ToolError(
      'This component is too large to save. Use fewer Pieces.'
    );
  return parsed;
}

async function storeComponent(ctx: ToolContext, c: SavedComponent) {
  const { id, ...doc } = c;
  await componentsRef(ctx).doc(id).set(doc);
}

export function registerSketchTools(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'list_sketches',
    {
      title: 'List Playground sketches',
      description: `Admins only. Lists the Playground sketches on this site, newest first: layouts an admin designed for Claude to build. ${SITE_NOTE} Read one with get_sketch.`,
      inputSchema: {
        status: z
          .enum(['open', 'built'])
          .optional()
          .describe('Open sketches are waiting to be built.'),
      },
      annotations: READ_ONLY,
    },
    ({ status }) =>
      run('list_sketches', ctx, async () => {
        await assertSketchAccess(ctx);
        const snap = await ctx.db
          .collection(SKETCHES_COLLECTION)
          .orderBy('updatedAt', 'desc')
          .select(...LIST_FIELDS)
          .limit(LIST_SCAN)
          .get();
        const sketches = snap.docs
          .map((d) => listRow(d.id, d.data()))
          .filter((s) => !status || s.status === status)
          .slice(0, LIST_LIMIT);
        return { sketches };
      })
  );

  server.registerTool(
    'get_sketch',
    {
      title: 'Read a Playground sketch',
      description: `Admins only. Returns a sketch with its picture (only when the Playground saved one after the last change), every Frame with an outline of its Pieces, the flat pieces list, the instructions for Claude and updated_at. Build the chosen Frame (chosen_frame_id) from the real Shells, shared components and token classes it names; reuse each text Piece's locale or say-list key exactly, and run "new copy" text through the ui-copy skill. Follow the instructions, which are notes for you and never part of the layout. When the work ships, call mark_sketch_built with the PR link. ${SKETCH_FORMAT}`,
      inputSchema: { sketch_id: SKETCH_ID },
      annotations: READ_ONLY,
    },
    async ({ sketch_id }): Promise<CallToolResult> => {
      let picture: Buffer | null = null;
      const result = await run('get_sketch', ctx, async () => {
        await assertSketchAccess(ctx);
        const { sketch } = await loadSketch(ctx, sketch_id);
        // No picturePath means none was saved on this site (a synced copy drops prod's).
        // An old picture shows a layout that no longer exists, so leave it out and say so.
        const stale =
          !!sketch.picturePath &&
          (sketch.pictureUpdatedAt ?? 0) < sketch.updatedAt;
        picture =
          sketch.picturePath && !stale
            ? await readPicture(sketch_id).catch(() => null)
            : null;
        return {
          ...summary(sketch),
          has_picture: picture !== null,
          picture_updated_at: picture ? iso(sketch.pictureUpdatedAt) : null,
          // The tree changed after the picture was taken; trust the pieces over the picture.
          picture_is_stale: stale,
          chosen_frame_id: sketch.chosenFrameId ?? null,
          frames: sketch.frames.map((f) => ({
            ...hideBase(f),
            outline: frameOutline(sketch.pieces, f.id),
            ...changesOf(sketch, f),
          })),
          pieces: sketch.pieces.map(hidePicture),
          instructions: sketch.instructions,
          widget_views: Object.fromEntries(
            Object.entries(WIDGET_FRAME_LIST).flatMap(([t, e]) =>
              e.views ? [[t, e.views]] : []
            )
          ),
        };
      });
      const shown = picture as Buffer | null;
      if (result.isError || !shown) return result;
      return {
        content: [
          {
            type: 'image',
            data: shown.toString('base64'),
            mimeType: 'image/png',
          },
          ...result.content,
        ],
      };
    }
  );

  const contentInput = {
    frames: looseArray(MAX_FRAMES),
    pieces: looseArray(MAX_PIECES),
    instructions: looseArray(MAX_INSTRUCTIONS),
    chosen_frame_id: z.string().min(1).max(100).optional(),
  };

  server.registerTool(
    'create_sketch',
    {
      title: 'Draft a Playground sketch',
      description: `Admins only. Drafts a new Open sketch the admin opens in the Playground (open_url) to adjust, for example "three layouts for the Poll results view" as three Frames side by side. Build it from real Shells, shared components and token classes only. ${SITE_NOTE} ${SKETCH_FORMAT}`,
      inputSchema: {
        title: z.string().trim().min(1).max(MAX_TITLE),
        ...contentInput,
        pieces: contentInput.pieces.default([]),
        instructions: contentInput.instructions.default([]),
      },
      annotations: CREATES,
      _meta: sketchCanvasMeta,
    },
    (input) =>
      runWithCanvas('create_sketch', ctx, async () => {
        await assertSketchAccess(ctx);
        const id = randomUUID();
        const now = Date.now();
        const person = await personOf(ctx);
        const sketch = buildSketch(
          id,
          {
            schemaVersion: SKETCH_SCHEMA_VERSION,
            title: input.title,
            status: 'open',
            createdBy: person,
            updatedBy: person,
            createdAt: now,
            updatedAt: now,
          },
          input,
          input.chosen_frame_id ?? undefined
        );
        const chosen = sketch.chosenFrameId ?? sketch.frames[0]?.id;
        await reserveWrite(ctx);
        const batch = ctx.db.batch();
        const { id: _id, ...doc } = { ...sketch, chosenFrameId: chosen };
        void _id;
        batch.create(refOf(ctx, id), doc);
        logActivity(
          ctx,
          batch,
          {
            action: 'create',
            itemType: 'sketch',
            itemId: id,
            title: sketch.title,
          },
          now
        );
        await batch.commit();
        const made = { ...sketch, chosenFrameId: chosen };
        return { result: summary(made), sketch: made };
      })
  );

  server.registerTool(
    'update_sketch',
    {
      title: 'Edit a Playground sketch',
      description: `Admins only. Changes a sketch. Call get_sketch first and pass its updated_at; a list you send (frames, pieces or instructions) replaces that whole list, and a list you leave out stays as it is. The previous version is kept (list_revisions, restore_revision). ${SKETCH_FORMAT}`,
      inputSchema: {
        sketch_id: SKETCH_ID,
        updated_at: z.string().min(1).describe('updated_at from get_sketch.'),
        title: z.string().trim().min(1).max(MAX_TITLE).optional(),
        frames: contentInput.frames.optional(),
        pieces: contentInput.pieces.optional(),
        instructions: contentInput.instructions.optional(),
        chosen_frame_id: contentInput.chosen_frame_id,
      },
      annotations: OVERWRITES,
      _meta: sketchCanvasMeta,
    },
    (input) =>
      runWithCanvas('update_sketch', ctx, async () => {
        await assertSketchAccess(ctx);
        const { snap, sketch } = await loadSketch(ctx, input.sketch_id);
        if (iso(sketch.updatedAt) !== input.updated_at)
          throw new ToolError(CONFLICT);
        const frameIds = new Set(
          (input.frames ?? sketch.frames).map((f) => idOf(f as Raw))
        );
        const next = buildSketch(
          sketch.id,
          { ...sketch, title: input.title ?? sketch.title },
          {
            frames: input.frames
              ? keepBases(input.frames, sketch.frames)
              : (sketch.frames as unknown as Raw[]),
            pieces: input.pieces
              ? keepPictures(input.pieces, sketch.pieces)
              : (sketch.pieces as unknown as Raw[]),
            instructions: (input.instructions ?? sketch.instructions) as Raw[],
          },
          input.chosen_frame_id ??
            (sketch.chosenFrameId && frameIds.has(sketch.chosenFrameId)
              ? sketch.chosenFrameId
              : undefined)
        );
        await reserveWrite(ctx);
        const saved = await saveSketch(ctx, snap, sketch, next, 'update');
        return {
          result: saved,
          sketch: {
            ...next,
            updatedAt: saved.updated_at
              ? Date.parse(saved.updated_at)
              : Date.now(),
          },
        };
      })
  );

  server.registerTool(
    'mark_sketch_built',
    {
      title: 'Mark a sketch Built',
      description:
        'Admins only. Marks a sketch Built with the link to the pull request that built it, once that PR is open or merged. The previous status is kept (restore_revision undoes it).',
      inputSchema: {
        sketch_id: SKETCH_ID,
        pr_url: z
          .string()
          .regex(PR_URL, 'A GitHub pull request link.')
          .describe('https://github.com/<owner>/<repo>/pull/<number>'),
      },
      annotations: OVERWRITES,
    },
    ({ sketch_id, pr_url }) =>
      run('mark_sketch_built', ctx, async () => {
        await assertSketchAccess(ctx);
        const { snap, sketch } = await loadSketch(ctx, sketch_id);
        await reserveWrite(ctx);
        const saved = await saveSketch(
          ctx,
          snap,
          sketch,
          { ...sketch, status: 'built', builtPrUrl: pr_url },
          'update',
          false
        );
        return { ...saved, status: 'built', built_pr_url: pr_url };
      })
  );

  server.registerTool(
    'open_sketch_canvas',
    {
      title: 'Show a sketch on a canvas',
      description: `Admins only. Shows a Playground sketch on a canvas in the chat, where the admin moves and edits its Frames and Pieces with you and their edits save as they work. Use it when the admin wants to work on a sketch here. Read the sketch with get_sketch before you change it. ${SITE_NOTE}`,
      inputSchema: { sketch_id: SKETCH_ID },
      annotations: READ_ONLY,
      _meta: sketchCanvasMeta,
    },
    ({ sketch_id }) =>
      runWithCanvas('open_sketch_canvas', ctx, async () => {
        await assertSketchAccess(ctx);
        const { sketch } = await loadSketch(ctx, sketch_id);
        return { result: summary(sketch), sketch };
      })
  );

  server.registerTool(
    'save_sketch_canvas',
    {
      title: 'Save the sketch canvas',
      description:
        "Only the sketch canvas calls this, to save the admin's own edits. Use update_sketch instead.",
      // The Playground page saves whatever its editor makes, so the canvas takes the same; only the size is capped.
      inputSchema: {
        sketch_id: SKETCH_ID,
        updated_at: z.string().min(1),
        title: z.string().trim().min(1).max(MAX_TITLE),
        frames: looseArray(CANVAS_MAX_ITEMS),
        pieces: looseArray(CANVAS_MAX_ITEMS),
        instructions: looseArray(CANVAS_MAX_ITEMS),
        chosen_frame_id: contentInput.chosen_frame_id,
      },
      annotations: OVERWRITES,
      _meta: sketchCanvasOnlyMeta,
    },
    (input) =>
      run('save_sketch_canvas', ctx, async () => {
        await assertSketchAccess(ctx);
        const ref = refOf(ctx, input.sketch_id);
        const snap = await ref.get();
        if (!snap.exists) return { saved: false, reason: 'missing' };
        const sketch = parseSketch(input.sketch_id, snap.data());
        if (iso(sketch.updatedAt) !== input.updated_at)
          return { saved: false, reason: 'conflict' };
        const next = fitBases(
          parseSketch(sketch.id, {
            ...sketch,
            title: input.title,
            frames: keepBases(input.frames, sketch.frames),
            pieces: keepPictures(input.pieces, sketch.pieces),
            instructions: input.instructions,
            chosenFrameId: input.chosen_frame_id,
          })
        );
        if (Buffer.byteLength(JSON.stringify(next), 'utf8') > MAX_SKETCH_JSON)
          return { saved: false, reason: 'too_large' };
        await reserveCanvasSave(ctx);
        const now = Date.now();
        // The admin's own edits, saved as the Playground page saves them: no revision and no Claude activity entry.
        try {
          await ref.update(
            {
              title: next.title,
              frames: next.frames,
              pieces: next.pieces,
              instructions: next.instructions,
              chosenFrameId:
                next.chosenFrameId ?? admin.firestore.FieldValue.delete(),
              updatedBy: await personOf(ctx),
              updatedAt: now,
            },
            { lastUpdateTime: snap.updateTime as admin.firestore.Timestamp }
          );
        } catch (err) {
          if ((err as { code?: unknown }).code === 9)
            return { saved: false, reason: 'conflict' };
          throw err;
        }
        return { saved: true, updated_at: iso(now) };
      })
  );

  server.registerTool(
    'list_sketch_components',
    {
      title: 'List saved Playground components',
      description: `Admins only. Lists My components: groups of Pieces admins saved in the Playground to reuse, newest first, each with its size, an outline and its pieces. Top-level pieces are placed from the component's top-left corner. Put one in a sketch with add_component_to_sketch. ${SITE_NOTE}`,
      inputSchema: {},
      annotations: READ_ONLY,
    },
    async (): Promise<CallToolResult> => {
      let list: SavedComponent[] = [];
      const out = await run('list_sketch_components', ctx, async () => {
        await assertSketchAccess(ctx);
        list = await listComponents(ctx);
        return { components: list.map(componentRow) };
      });
      return out.isError
        ? out
        : { ...out, _meta: { [COMPONENTS_META]: canvasComponents(list) } };
    }
  );

  server.registerTool(
    'save_sketch_component',
    {
      title: 'Save Pieces as a Playground component',
      description:
        'Admins only. Saves Pieces from a sketch to My components under a name. Any admin can then add them from the Playground gallery or with add_component_to_sketch. Send Pieces that sit side by side in one box or Frame. The layers inside them come along. Call get_sketch first for the piece ids.',
      inputSchema: {
        sketch_id: SKETCH_ID,
        piece_ids: z.array(z.string().min(1).max(100)).min(1).max(200),
        name: z.string().trim().min(1).max(MAX_COMPONENT_NAME),
      },
      annotations: CREATES,
    },
    ({ sketch_id, piece_ids, name }) =>
      run('save_sketch_component', ctx, async () => {
        await assertSketchAccess(ctx);
        const { sketch } = await loadSketch(ctx, sketch_id);
        const draft = componentFromSketch(sketch, piece_ids, name);
        if (typeof draft === 'string')
          throw new ToolError(`The component was not saved. ${draft}`);
        const saved = await checkedComponent(ctx, draft);
        await reserveWrite(ctx);
        await storeComponent(ctx, saved);
        return componentRow(saved);
      })
  );

  server.registerTool(
    'add_component_to_sketch',
    {
      title: 'Add a saved component to a sketch',
      description: `Admins only. Adds new copies of a saved component's Pieces to a Frame of a sketch, its top-left corner at x, y inside parent_id (a box Piece) or the Frame itself. Call get_sketch first and pass its updated_at. The previous version is kept (list_revisions, restore_revision).`,
      inputSchema: {
        sketch_id: SKETCH_ID,
        updated_at: z.string().min(1).describe('updated_at from get_sketch.'),
        component_id: COMPONENT_ID,
        frame_id: z.string().min(1).max(100),
        parent_id: z.string().min(1).max(100).optional(),
        x: z.number().min(0).max(10000).default(16),
        y: z.number().min(0).max(10000).default(16),
      },
      annotations: OVERWRITES,
      _meta: sketchCanvasMeta,
    },
    (input) =>
      runWithCanvas('add_component_to_sketch', ctx, async () => {
        await assertSketchAccess(ctx);
        const { snap, sketch } = await loadSketch(ctx, input.sketch_id);
        if (iso(sketch.updatedAt) !== input.updated_at)
          throw new ToolError(CONFLICT);
        if (!sketch.frames.some((f) => f.id === input.frame_id))
          throw new ToolError('frame_id is not a Frame in this sketch.');
        const parent = input.parent_id
          ? sketch.pieces.find((p) => p.id === input.parent_id)
          : undefined;
        if (
          input.parent_id &&
          (parent?.frameId !== input.frame_id || parent.kind !== 'box')
        )
          throw new ToolError(
            'parent_id is not a box Piece in that Frame. Leave it out to add to the Frame itself.'
          );
        const compSnap = await componentsRef(ctx).doc(input.component_id).get();
        if (!compSnap.exists)
          throw new ToolError(
            'No component has that id. list_sketch_components lists every component with its component_id.'
          );
        const component = parseSavedComponent(compSnap.id, compSnap.data());
        const placed = placeComponentInSketch(
          sketch,
          component,
          input.frame_id,
          input.parent_id ?? null,
          { x: input.x, y: input.y }
        );
        const next = parseSketch(sketch.id, placed.sketch);
        if (next.pieces.length > MAX_PIECES)
          throw new ToolError(
            `A sketch holds at most ${MAX_PIECES} Pieces. Remove some first.`
          );
        if (Buffer.byteLength(JSON.stringify(next), 'utf8') > MAX_SKETCH_JSON)
          throw new ToolError('This Sketch is too large to add the component.');
        await reserveWrite(ctx);
        const saved = await saveSketch(ctx, snap, sketch, next, 'update');
        return {
          result: { ...saved, piece_ids: placed.ids },
          sketch: {
            ...next,
            updatedAt: saved.updated_at
              ? Date.parse(saved.updated_at)
              : Date.now(),
          },
        };
      })
  );

  server.registerTool(
    'save_sketch_component_canvas',
    {
      title: 'Save a component from the sketch canvas',
      description:
        "Only the sketch canvas calls this, to save the admin's own pick. Use save_sketch_component instead.",
      inputSchema: {
        name: z.string().trim().min(1).max(MAX_COMPONENT_NAME),
        w: z.number().min(1).max(10000),
        h: z.number().min(1).max(10000),
        pieces: looseArray(MAX_COMPONENT_PIECES),
      },
      annotations: CREATES,
      _meta: sketchCanvasOnlyMeta,
    },
    (input) =>
      run('save_sketch_component_canvas', ctx, async () => {
        await assertSketchAccess(ctx);
        const saved = await checkedComponent(ctx, input);
        await reserveCanvasSave(ctx);
        await storeComponent(ctx, saved);
        return { saved: true, component_id: saved.id };
      })
  );

  server.registerTool(
    'delete_sketch_component',
    {
      title: 'Delete a saved component',
      description:
        'Only the sketch canvas calls this, when the admin deletes one of My components. Sketches keep the copies they already hold.',
      inputSchema: { component_id: COMPONENT_ID },
      annotations: OVERWRITES,
      _meta: sketchCanvasOnlyMeta,
    },
    ({ component_id }) =>
      run('delete_sketch_component', ctx, async () => {
        await assertSketchAccess(ctx);
        const ref = componentsRef(ctx).doc(component_id);
        if (!(await ref.get()).exists) return { deleted: true };
        await reserveCanvasSave(ctx);
        await ref.delete();
        return { deleted: true };
      })
  );
}
