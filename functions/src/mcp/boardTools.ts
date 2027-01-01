import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  ROOM_LAYOUT_KEY,
  ROOM_PLAN_KEY,
  SEATING_ROOM_GUIDE,
  SEATING_ROOM_PLAN_GUIDE,
} from './seatingRoom';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { ToolContext } from './activity';
import { PAGE_SIZE, publicOrigin } from './config';
import { BOARD_TEMPLATES } from '../shared/boardLayout/boardTemplates';
import { SNAP_ZONE_LAYOUTS } from '../shared/boardLayout/snapZones';
import {
  canArrangeBoards,
  canAutoSizeNotes,
  canUseWidget,
  loadWidgetAccessContext,
} from './boardConfig';
import {
  LIBRARY_ITEM_KEYS,
  MAX_BOARDS_SCANNED,
  assertBoardId,
  boardName,
  boardWidgets,
  boardsPath,
  collectionPath,
  describeBoard,
  hiddenKey,
  inUseNote,
  loadCollections,
  readBoard,
  resolveBoardScreen,
  type BoardScreen,
} from './boardStore';
import { liveBoardView } from './boardShare';
import { SETTINGS_FIELD_LIST } from './settingsFieldList';
import { WIDGET_CATALOGUE } from './widgetCatalogue.gen';
import {
  hasWidgetSchema,
  loadWidgetSchemas,
  partialWidgetSchema,
  widgetDefinitions,
} from './widgetConfigValidator';
import { WIDGET_TYPE_LIST } from './widgetTypeList';
import { CREATES, OVERWRITES, READ_ONLY, iso, run } from './toolKit';
import {
  BOARD_BACKGROUNDS,
  MAX_BOARD_NAME,
  MAX_BOARDS_PER_CALL,
  MAX_OPS_PER_CALL,
  MAX_WIDGET_TITLE,
  MAX_WIDGETS_PER_BOARD,
  createBoards,
  editBoard,
  tidyBoard,
  type EditResult,
} from './boardWrite';
import { finiteOrZero } from '../utils/guards';
import {
  MAX_CONNECTION_STEPS,
  connectionsOut,
  offeredActions,
  offeredFollows,
} from './boardConnections';
import { DEFAULT_BOARD_BACKGROUND } from '../shared/backgrounds';
import { templateMainZone } from '../shared/boardLayout/boardTemplates';

const MAX_GUIDE_WIDGETS = 8;

const screenInput = z
  .object({
    w: z.number().int().min(320).max(10000),
    h: z.number().int().min(240).max(10000),
  })
  .optional()
  .describe(
    "Screen size in pixels to lay the board out for, e.g. {w: 1024, h: 768} for a 4:3 projector. Omit for the teacher's own screen."
  );

const screenOut = (screen: BoardScreen) => ({
  w: screen.w,
  h: screen.h,
  from:
    screen.source === 'request'
      ? 'this request'
      : screen.source === 'recorded'
        ? "the teacher's last full-screen size"
        : 'the 16:9 default (no screen recorded yet)',
});

const where = (name: string) =>
  `Open ${publicOrigin()} and pick "${name}" in the Boards list.`;

const str = (value: unknown): string =>
  typeof value === 'string' ? value : '';

const lastChanged = (data: Record<string, unknown>): number =>
  finiteOrZero(data.updatedAt) || finiteOrZero(data.createdAt);

const BOARD_LIST_FIELDS = [
  'name',
  'updatedAt',
  'createdAt',
  'collectionId',
  'isPinned',
  'claudeEditedAt',
  'linkedShareId',
  'linkedShareRole',
] as const;

const shareRole = (data: Record<string, unknown>): string | null => {
  if (!str(data.linkedShareId)) return null;
  const role = str(data.linkedShareRole);
  return role && role !== 'owner' ? role : null;
};

function decodeOffset(cursor: string | undefined): number {
  const n = Number(cursor ?? 0);
  return Number.isInteger(n) && n >= 0 && n < MAX_BOARDS_SCANNED ? n : 0;
}

const TEACHER_QUESTIONS = [
  'Grade and subject.',
  'The activity and which part of the lesson the board is for.',
  'A new board or an existing one (and which).',
  "Content you shouldn't invent: links, quiz topic, timer lengths, group or station names.",
  "The screen, if it isn't the one Spartboard recorded (for example a 4:3 projector).",
];

const GUIDE_STEPS = [
  'Ask only for what you cannot infer from the conversation (questions below).',
  'State a short plan in a sentence or two: the template, each widget and what it holds. Then build it.',
  'Small follow-up tweaks ("make the timer 5 minutes") need no new plan.',
  'Read get_board before changing an existing board, and after every change look at the returned picture and layout check.',
  'Place widgets on template zones or snap zones, never at raw pixel positions.',
  'To straighten a board the teacher arranged by hand, use tidy_board: it moves and resizes widgets onto snap zones and changes nothing else.',
];

const ARRANGED_STEPS = [
  GUIDE_STEPS[0],
  'State a short plan in a sentence or two: each widget, what it holds and which one matters most. Then build it.',
  GUIDE_STEPS[2],
  'Leave zone_id out. Spartboard gives every widget a place and a size that suits it. Set most_important: true on the one widget students look at most, if there is one.',
  'The teacher\'s words win. If they ask for a widget along an edge ("timer across the top"), set across. Use zone_id only when they name another exact spot.',
  'Pick few widgets: only what the activity needs. The templates below suggest widgets for common activities, not places.',
  'If a call says widgets would be too small to read, tell the teacher which ones before you build, and offer a second board or leaving one out. Send crowded_ok: true only if they want the crowded board.',
  'After every change look at the returned picture, where notes show their real text, and fix each layout_check line you can before you answer. If a line comes from something the teacher asked for, leave it and say so in one line.',
  'Read get_board before changing an existing board. A widget you add goes in open space, or the others shrink to make room and keep their relative places. Locked and pinned widgets never move.',
  'To lay a whole board out again, use arrange with most_important_widget_id, not apply_template.',
  'To straighten a board the teacher arranged by hand, use tidy_board: it keeps who is left, right, above and below, lines up the edges and gives each widget a good size.',
];

const NOTE_WRITING =
  'Write a note to be read from the back of the room: a bold heading and two to five short steps, about 40 words at most, for example <h3>Partner debate</h3><ol><li>Read the claim.</li><li>Find two pieces of evidence.</li></ol>. Put longer text on a second note or a linked document.';

const LOOKS_NOTE =
  "Background and note colors go together. Use one of `looks` unless the teacher asks for other colors: its background_id for the board and its note_color as each Text widget's bgColor.";

const CONNECT_NOTE =
  'When widgets on a board work together, offer once, in one line, to connect them, for example "Want the timer to start each time a name is picked?". Connect them with edit_board only after the teacher says yes. connect_steps runs actions in order; follow keeps one widget matching another. The teacher can change or remove a connection on the board.';

const connectionsGuide = (types: readonly string[]) =>
  types.flatMap((type) => {
    const actions = offeredActions(type);
    const follows = offeredFollows(type).filter((t) => types.includes(t));
    const hasActions = Object.keys(actions).length > 0;
    if (!hasActions && follows.length === 0) return [];
    return [
      {
        type,
        ...(hasActions ? { actions } : {}),
        ...(follows.length > 0 ? { can_follow: follows } : {}),
      },
    ];
  });

export const BOARD_LOOKS = [
  {
    look: 'Bright',
    background_id: DEFAULT_BOARD_BACKGROUND,
    note_color: '#fef9c3',
  },
  { look: 'Deep blue', background_id: 'bg-sky-900', note_color: '#dbeafe' },
  { look: 'Green', background_id: 'bg-emerald-950', note_color: '#dcfce7' },
  { look: 'Purple', background_id: 'bg-purple-950', note_color: '#f3e8ff' },
  { look: 'Plain', background_id: 'bg-white', note_color: '#f3f4f6' },
];

const NOTES = [
  'Embedded Google Docs, Slides, Sheets and Drive files only show for viewers who can open the file; remind the teacher to share it with view access.',
  "Class-based widgets (stations, name picker, seating chart, attendance) use the board's class. Never write student names; if no class is set, tell the teacher to pick one on the board.",
  'Boards are tuned to one screen shape. When the teacher will show the board on a different screen, pass that screen size.',
  'If get_board says the board may be on screen in class, check with the teacher before changes students would see.',
  'About 20 widgets per board at most.',
];

const AUTO_TEXT_NOTE =
  'A note\'s text size: leave out fontSize and textSizePreset unless the teacher asks for a size, and a new note fills its box. To make an older note fill its box, set textSizePreset to "auto".';

const CHAINING = [
  'Quiz board: create_quiz, then put a Quiz widget with that quiz id on the board and a timer. Add a QR code only with a link the teacher gives you; the teacher assigns the quiz in Spartboard.',
  'Station rotation: a Stations widget with the station names, a timer set to the rotation length and Expectations for noise level.',
  'Discussion: a Text widget with the question, a name picker, and an Activity Wall made with create_activity_wall for responses.',
  'Seating chart: to build the teacher\'s real room from a photo or a description, call save_seating_room: it saves the room to their Seating Chart, ready on every board, with no board needed. To set up a Seating widget on a board, send settings.room_layout, for example { "layout": "pods", "seats": 28 }, or settings.room_plan. Ask for widget_details of seating-chart first. The teacher seats students in Spartboard.',
  'Lesson slides: an Embed widget with the Google Slides link (an edit link works), with a Text widget for key points beside it.',
];

function settingsLabels(type: string): { setting: string; label: string }[] {
  const seen = new Set<string>();
  const out: { setting: string; label: string }[] = [];
  for (const field of SETTINGS_FIELD_LIST[type] ?? []) {
    const match = /^settings\.field:[^#]+#(.+)$/.exec(field.anchor);
    if (!match || seen.has(match[1])) continue;
    seen.add(match[1]);
    out.push({ setting: match[1], label: field.label });
  }
  return out;
}

function collectRefs(value: unknown, into: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) collectRefs(item, into);
    return;
  }
  if (typeof value !== 'object' || value === null) return;
  for (const [key, child] of Object.entries(value)) {
    if (key === '$ref' && typeof child === 'string') {
      const name = decodeURIComponent(child.replace(/^#\/definitions\//, ''));
      if (!into.has(name)) {
        into.add(name);
        collectRefs(widgetDefinitions()[name], into);
      }
    } else collectRefs(child, into);
  }
}

const MAX_SETTING_NAMES = 25;

function settingProps(type: string): Record<string, unknown> {
  const props = partialWidgetSchema(type)?.properties;
  if (typeof props !== 'object' || props === null) return {};
  return Object.fromEntries(
    Object.entries(props).filter(([key]) => !hiddenKey(key))
  );
}

function settingNames(type: string): string[] {
  const panel = settingsLabels(type)
    .map((s) => s.setting)
    .filter((key) => !hiddenKey(key));
  return (panel.length > 0 ? panel : Object.keys(settingProps(type))).slice(
    0,
    MAX_SETTING_NAMES
  );
}

function settingsSchema(type: string): Record<string, unknown> | null {
  const full = partialWidgetSchema(type);
  if (!full) return null;
  const schema = { ...full, properties: settingProps(type) };
  const refs = new Set<string>();
  collectRefs(schema, refs);
  if (refs.size === 0) return schema;
  return {
    ...schema,
    definitions: Object.fromEntries(
      [...refs].map((name) => [name, widgetDefinitions()[name]])
    ),
  };
}

export async function buildBoardGuide(
  ctx: ToolContext,
  widgetTypes: readonly string[] = []
) {
  await loadWidgetSchemas();
  const access = await loadWidgetAccessContext(ctx.db, ctx.uid, ctx.email);
  const types = WIDGET_TYPE_LIST.filter((t) => hasWidgetSchema(t));
  const allowed = await Promise.all(
    types.map(async (t) => (await canUseWidget(access, t)).ok)
  );
  const usable = types.filter((_, i) => allowed[i]);
  const usableSet = new Set(usable);
  const screen = await resolveBoardScreen(ctx);
  const details: Record<string, unknown> = {};
  const unknown: string[] = [];
  for (const type of widgetTypes.slice(0, MAX_GUIDE_WIDGETS)) {
    if (!usableSet.has(type)) {
      unknown.push(type);
      continue;
    }
    details[type] = {
      name: WIDGET_CATALOGUE[type]?.name ?? type,
      settings_schema: settingsSchema(type),
      settings_panel: settingsLabels(type).filter((s) => !hiddenKey(s.setting)),
      ...(type === 'seating-chart'
        ? {
            room_layout: SEATING_ROOM_GUIDE,
            room_plan: SEATING_ROOM_PLAN_GUIDE,
          }
        : {}),
    };
  }
  const arranging = await canArrangeBoards(access);
  const notes = [
    ...NOTES,
    ...((await canAutoSizeNotes(access)) ? [AUTO_TEXT_NOTE] : []),
    ...(arranging ? [NOTE_WRITING, LOOKS_NOTE, CONNECT_NOTE] : []),
  ];
  return {
    steps: arranging ? ARRANGED_STEPS : GUIDE_STEPS,
    ask_the_teacher_only_for: TEACHER_QUESTIONS,
    notes,
    chaining_examples: CHAINING,
    screen: screenOut(screen),
    templates: BOARD_TEMPLATES.map((t) => ({
      template_id: t.id,
      name: t.name,
      when_to_use: t.whenToUse,
      [arranging ? 'suggested_widgets' : 'zones']: t.slots.map((s) => ({
        ...(arranging
          ? s.zoneId === templateMainZone(t)
            ? { most_important: true }
            : {}
          : { zone_id: s.zoneId }),
        role: s.role,
        [arranging ? 'any_of' : 'suggested_widgets']: s.suggestedWidgets.filter(
          (w) => usableSet.has(w)
        ),
      })),
    })),
    ...(arranging
      ? { looks: BOARD_LOOKS, connections: connectionsGuide(usable) }
      : {}),
    snap_layouts: [
      { layout_id: 'full', zones: ['full'] },
      ...SNAP_ZONE_LAYOUTS.map((l) => ({
        layout_id: l.id,
        zones: l.zones.map((z) => z.id),
      })),
    ],
    backgrounds: BOARD_BACKGROUNDS.map((b) => ({
      background_id: b.id,
      name: b.name,
    })),
    widgets: usable.map((type) => ({
      type,
      name: WIDGET_CATALOGUE[type]?.name ?? type,
      ...(WIDGET_CATALOGUE[type]?.category
        ? { category: WIDGET_CATALOGUE[type].category }
        : {}),
      ...(LIBRARY_ITEM_KEYS[type]
        ? {
            library_item: {
              kind: LIBRARY_ITEM_KEYS[type].kind,
              setting: LIBRARY_ITEM_KEYS[type].key,
            },
          }
        : {}),
      settings:
        type === 'seating-chart'
          ? [ROOM_LAYOUT_KEY, ROOM_PLAN_KEY, ...settingNames(type)]
          : settingNames(type),
    })),
    widgets_this_teacher_cannot_use: types.length - usable.length,
    ...(Object.keys(details).length > 0 ? { widget_details: details } : {}),
    ...(unknown.length > 0
      ? {
          not_available: unknown.map(
            (t) => `"${t}" is not a widget this teacher can add.`
          ),
        }
      : {}),
    ...(widgetTypes.length > MAX_GUIDE_WIDGETS
      ? {
          note: `Details are given for the first ${MAX_GUIDE_WIDGETS} widgets; ask again for the rest.`,
        }
      : {}),
  };
}

const settingsInput = z
  .record(z.string(), z.unknown())
  .optional()
  .describe(
    "The widget's settings by name, from get_board_guide widget_types. Only the settings you send change."
  );
const titleInput = z.string().max(MAX_WIDGET_TITLE);
const zoneInput = z
  .string()
  .min(1)
  .max(64)
  .describe('A zone id of the layout, e.g. "left".');
const layoutInput = z
  .string()
  .min(1)
  .max(64)
  .optional()
  .describe(
    "A snap layout or template id from get_board_guide. In create_board it defaults to the board's template_id; in edit_board to an apply_template earlier in the same call."
  );
const libraryInput = z
  .string()
  .min(1)
  .max(128)
  .optional()
  .describe(
    "Id of the teacher's quiz, video activity, flashcard set, Activity Wall, Guided Learning activity or mini-app for this widget to show."
  );
const widgetSpec = z.object({
  type: z.string().min(1).max(64).describe('Widget type from get_board_guide.'),
  zone_id: zoneInput
    .optional()
    .describe(
      'An exact spot, e.g. "left". Needed unless get_board_guide says Spartboard gives widgets their places.'
    ),
  most_important: z
    .boolean()
    .optional()
    .describe(
      'True for the one widget students look at most; it gets more room.'
    ),
  across: z
    .enum(['top', 'bottom', 'left', 'right'])
    .optional()
    .describe(
      'Only when the teacher asks for this widget along that whole edge.'
    ),
  layout_id: layoutInput,
  title: titleInput.optional().describe('Title shown on the widget.'),
  settings: settingsInput,
  library_item_id: libraryInput,
});
const widgetId = z.string().min(1).max(128);
const connectionAction = z.object({
  widget_id: widgetId,
  action: z
    .string()
    .max(40)
    .optional()
    .describe("One of the widget's actions in get_board_guide connections."),
});

const opInput = z.discriminatedUnion('op', [
  widgetSpec.extend({ op: z.literal('add_widget') }),
  z.object({
    op: z.literal('update_widget'),
    widget_id: widgetId,
    settings: settingsInput,
    title: titleInput.nullable().optional().describe('null clears it.'),
    library_item_id: libraryInput,
  }),
  z.object({
    op: z.literal('move_widget'),
    widget_id: widgetId,
    zone_id: zoneInput,
    layout_id: layoutInput,
  }),
  z.object({ op: z.literal('remove_widget'), widget_id: widgetId }),
  z.object({
    op: z.literal('arrange'),
    most_important_widget_id: widgetId
      .optional()
      .describe('This widget gets more room.'),
  }),
  z.object({
    op: z.literal('connect_steps'),
    steps: z
      .array(
        connectionAction.extend({
          at_the_same_time: z.array(connectionAction).max(6).optional(),
          then: z
            .enum(['when_finished', 'right_away', 'next_button'])
            .optional()
            .describe(
              'What starts the next step. Default when_finished: a timer ends, or the action is done.'
            ),
          wait_seconds: z
            .number()
            .int()
            .min(1)
            .max(3600)
            .optional()
            .describe(
              'Seconds to wait before the next step, counted after then.'
            ),
        })
      )
      .min(1)
      .max(MAX_CONNECTION_STEPS),
    repeat: z
      .enum(['once', 'until_done'])
      .optional()
      .describe(
        'Steps repeat only if one of them waits: for something to finish, such as a timer, for wait_seconds, or for next_button. Otherwise they run once. until_done repeats until the names of a randomizer set to shuffle, or the items of a checklist, run out. With neither, it repeats until the teacher presses Stop.'
      ),
    repeat_count: z
      .number()
      .int()
      .min(2)
      .max(50)
      .optional()
      .describe('How many times to run the steps, if one of them waits.'),
  }),
  z.object({
    op: z.literal('follow'),
    leader_widget_id: widgetId,
    follower_widget_id: widgetId,
  }),
  z.object({
    op: z.literal('remove_connection'),
    connection_id: z.string().min(1).max(128),
  }),
  z.object({
    op: z.literal('apply_template'),
    template_id: z.string().min(1).max(64),
    widgets: z
      .array(z.object({ widget_id: widgetId, zone_id: zoneInput }))
      .max(MAX_WIDGETS_PER_BOARD)
      .describe('Which widget goes in which template zone.'),
  }),
  z.object({
    op: z.literal('rename'),
    name: z.string().min(1).max(MAX_BOARD_NAME),
  }),
  z.object({
    op: z.literal('set_background'),
    background: z
      .string()
      .min(1)
      .max(600)
      .describe('A background_id from get_board_guide.'),
  }),
]);

const crowdedInput = z
  .boolean()
  .optional()
  .describe(
    'True only after the teacher was told which widgets will be too small to read and still wants them all on one board.'
  );

const checksFit = async (ctx: ToolContext): Promise<boolean> =>
  canArrangeBoards(await loadWidgetAccessContext(ctx.db, ctx.uid, ctx.email));

type Picture = {
  png: Buffer;
  rooms: Buffer[];
  result: Record<string, unknown>;
};

function pictureOf(
  board: Record<string, unknown> & { id: string },
  shape: BoardScreen,
  checkFit: boolean
): Picture {
  const picture = describeBoard(board, shape, checkFit);
  return {
    png: picture.wireframe.png,
    rooms: picture.rooms,
    result: {
      board_id: board.id,
      name: boardName(board),
      widget_count: boardWidgets(board).length,
      widgets: picture.widgets,
      ...(picture.widgets_not_listed > 0
        ? { widgets_not_listed: picture.widgets_not_listed }
        : {}),
      ...connectionsOut(board),
      layout_check: picture.layout_check,
      where_to_find_it: where(boardName(board)),
    },
  };
}

function withImages(result: CallToolResult, pngs: Buffer[]): CallToolResult {
  if (result.isError || pngs.length === 0) return result;
  return {
    content: [
      ...pngs.map((png) => ({
        type: 'image' as const,
        data: png.toString('base64'),
        mimeType: 'image/png',
      })),
      ...result.content,
    ],
  };
}

export function editResultOf(
  edit: EditResult,
  shape: BoardScreen,
  checkFit = false
): Picture {
  const { png, rooms, result } = pictureOf(edit.board, shape, checkFit);
  const inUse = inUseNote(edit.before);
  return {
    png,
    rooms,
    result: {
      ...result,
      changes: edit.changes,
      ...(inUse ? { in_use: inUse } : {}),
      ...(edit.notes.length > 0 ? { notes: edit.notes } : {}),
      screen: screenOut(shape),
      ...(edit.revisionId
        ? { previous_version_revision_id: edit.revisionId }
        : {}),
    },
  };
}

export function registerBoardTools(server: McpServer, ctx: ToolContext): void {
  const { db, uid } = ctx;

  server.registerTool(
    'list_boards',
    {
      title: 'List boards',
      description: `Lists the teacher's Spartboard boards, most recently changed first, ${PAGE_SIZE} per page, with each board's collection and widget count. in_use means it was changed in Spartboard in the last few minutes and may be on screen in class.`,
      inputSchema: {
        search: z.string().max(100).optional().describe('Name contains.'),
        collection_id: z
          .string()
          .max(128)
          .optional()
          .describe(
            'Only boards in this collection, or "root" for boards outside any collection.'
          ),
        cursor: z.string().max(10).optional().describe('From next_cursor.'),
      },
      annotations: READ_ONLY,
    },
    ({ search, collection_id, cursor }) =>
      run('list_boards', ctx, async () => {
        const newest = (field: string) =>
          db
            .collection(boardsPath(uid))
            .orderBy(field, 'desc')
            .select(...BOARD_LIST_FIELDS)
            .limit(MAX_BOARDS_SCANNED)
            .get();
        const [byUpdated, byCreated, collections] = await Promise.all([
          newest('updatedAt'),
          newest('createdAt'),
          loadCollections(db, uid),
        ]);
        const byId = new Map<string, Record<string, unknown>>();
        for (const d of [...byUpdated.docs, ...byCreated.docs])
          if (!byId.has(d.id)) byId.set(d.id, d.data());
        const needle = (search ?? '').trim().toLowerCase();
        const rows = [...byId]
          .map(([id, data]) => ({ id, data }))
          .filter(({ data }) => {
            if (needle && !boardName(data).toLowerCase().includes(needle))
              return false;
            if (collection_id === undefined) return true;
            const at = str(data.collectionId) || null;
            return collection_id === 'root'
              ? at === null
              : at === collection_id;
          })
          .sort(
            (a, b) =>
              lastChanged(b.data) - lastChanged(a.data) ||
              a.id.localeCompare(b.id)
          );
        const offset = decodeOffset(cursor);
        const page = rows.slice(offset, offset + PAGE_SIZE);
        const counts =
          page.length === 0
            ? []
            : await db.getAll(
                ...page.map((r) => db.doc(`${boardsPath(uid)}/${r.id}`)),
                { fieldMask: ['widgets'] }
              );
        const countById = new Map(
          counts.map((d) => [d.id, boardWidgets(d.data() ?? {}).length])
        );
        const now = Date.now();
        const next = offset + PAGE_SIZE;
        return {
          boards: page.map(({ id, data }) => {
            const inUse = inUseNote(data, now);
            const role = shareRole(data);
            return {
              board_id: id,
              name: boardName(data),
              widget_count: countById.get(id) ?? 0,
              collection: collectionPath(
                str(data.collectionId) || null,
                collections
              ),
              collection_id: str(data.collectionId) || null,
              ...(data.isPinned === true ? { pinned: true } : {}),
              ...(role ? { shared_with_you_as: role } : {}),
              updated_at: iso(data.updatedAt ?? data.createdAt),
              in_use: inUse !== null,
            };
          }),
          next_cursor:
            next < rows.length && next < MAX_BOARDS_SCANNED
              ? String(next)
              : null,
        };
      })
  );

  server.registerTool(
    'get_board',
    {
      title: 'Get a board',
      description:
        "Returns a board's widgets with their type, position, snap zone, settings and library item, a plain layout check (overlaps, widgets under the app's buttons or dock, empty space) and a wireframe picture of the board on the teacher's screen. Student names and class data are never included.",
      inputSchema: {
        board_id: z.string().min(1).max(128),
        screen: screenInput,
      },
      annotations: READ_ONLY,
    },
    async ({ board_id, screen }) => {
      let png: Buffer | null = null;
      let rooms: Buffer[] = [];
      const result = await run('get_board', ctx, async () => {
        assertBoardId(board_id);
        const board = await liveBoardView(ctx, await readBoard(ctx, board_id));
        const shape = await resolveBoardScreen(ctx, screen);
        const collections = await loadCollections(db, uid);
        await loadWidgetSchemas();
        const picture = describeBoard(board, shape, await checksFit(ctx));
        png = picture.wireframe.png;
        rooms = picture.rooms;
        const inUse = inUseNote(board);
        const role = shareRole(board);
        return {
          board_id,
          name: boardName(board),
          collection: collectionPath(
            str(board.collectionId) || null,
            collections
          ),
          updated_at: iso(board.updatedAt ?? board.createdAt),
          ...(inUse ? { in_use: inUse } : {}),
          ...(role
            ? {
                shared_with_you_as: role,
                note: 'Another teacher owns this board and shares it with this teacher.',
              }
            : {}),
          screen: screenOut(shape),
          widget_count: boardWidgets(board).length,
          widgets: picture.widgets,
          ...(picture.widgets_not_listed > 0
            ? { widgets_not_listed: picture.widgets_not_listed }
            : {}),
          ...connectionsOut(board),
          layout_check: picture.layout_check,
          where_to_find_it: where(boardName(board)),
        };
      });
      const image = png as Buffer | null;
      if (result.isError || !image) return result;
      return withImages(result, [image, ...rooms]);
    }
  );

  server.registerTool(
    'get_board_guide',
    {
      title: 'Get the board building guide',
      description:
        "Read before building or changing a board. Returns the steps and the questions to ask the teacher, activity templates with their zones, snap layouts, the widgets this teacher can use with their settings, and chaining examples. widget_types adds each named widget's full settings schema.",
      inputSchema: {
        widget_types: z
          .array(z.string().max(64))
          .max(20)
          .optional()
          .describe(
            `Widget types to return full settings for, e.g. ["time-tool", "text"]; at most ${MAX_GUIDE_WIDGETS}.`
          ),
      },
      annotations: READ_ONLY,
    },
    ({ widget_types }) =>
      run('get_board_guide', ctx, async () => {
        return buildBoardGuide(ctx, widget_types ?? []);
      })
  );

  server.registerTool(
    'create_board',
    {
      title: 'Create boards',
      description: `Creates up to ${MAX_BOARDS_PER_CALL} new boards at the top of the teacher's Boards list, each with up to ${MAX_WIDGETS_PER_BOARD} widgets, placed as get_board_guide says and set up with real settings and library items. Read get_board_guide first and agree a short plan with the teacher. Returns each board's wireframe picture and layout check.`,
      inputSchema: {
        boards: z
          .array(
            z.object({
              name: z.string().min(1).max(MAX_BOARD_NAME),
              template_id: z
                .string()
                .min(1)
                .max(64)
                .optional()
                .describe(
                  'Template from get_board_guide, when widgets use its zone_ids.'
                ),
              collection_id: z
                .string()
                .min(1)
                .max(128)
                .optional()
                .describe(
                  'Only when the teacher names a collection (ids from list_boards).'
                ),
              background: z
                .string()
                .min(1)
                .max(600)
                .optional()
                .describe('A background_id from get_board_guide.'),
              widgets: z.array(widgetSpec).max(MAX_WIDGETS_PER_BOARD),
            })
          )
          .min(1)
          .max(MAX_BOARDS_PER_CALL),
        screen: screenInput,
        crowded_ok: crowdedInput,
      },
      annotations: CREATES,
    },
    async ({ boards, screen, crowded_ok }) => {
      const pngs: Buffer[] = [];
      const result = await run('create_board', ctx, async () => {
        const shape = await resolveBoardScreen(ctx, screen);
        const checkFit = await checksFit(ctx);
        const created = await createBoards(ctx, boards, shape, crowded_ok);
        const out = created.boards.map((board) => {
          const picture = pictureOf(board, shape, checkFit);
          pngs.push(picture.png, ...picture.rooms);
          return picture.result;
        });
        return {
          boards: out,
          ...(created.notes.length > 0 ? { notes: created.notes } : {}),
          screen: screenOut(shape),
        };
      });
      return withImages(result, pngs);
    }
  );

  server.registerTool(
    'edit_board',
    {
      title: 'Edit a board',
      description: `Changes one of the teacher's boards with up to ${MAX_OPS_PER_CALL} changes applied together: add_widget, update_widget (settings, title or library item), move_widget (to a zone), remove_widget, arrange (place and size every widget again, if get_board_guide says Spartboard gives widgets their places), connect_steps, follow and remove_connection (make widgets work together, only after the teacher says yes), apply_template (move widgets onto a template's zones), rename and set_background. If any change is refused nothing is saved. Read get_board first for widget ids. The previous version is kept for 30 days; restore_revision undoes it. Never deletes a board.`,
      inputSchema: {
        board_id: z.string().min(1).max(128),
        changes: z.array(opInput).min(1).max(MAX_OPS_PER_CALL),
        screen: screenInput,
        crowded_ok: crowdedInput,
      },
      annotations: OVERWRITES,
    },
    async ({ board_id, changes, screen, crowded_ok }) => {
      const pngs: Buffer[] = [];
      const result = await run('edit_board', ctx, async () => {
        assertBoardId(board_id);
        const shape = await resolveBoardScreen(ctx, screen);
        const checkFit = await checksFit(ctx);
        const edit = await editBoard(ctx, board_id, changes, shape, crowded_ok);
        const picture = editResultOf(edit, shape, checkFit);
        pngs.push(picture.png, ...picture.rooms);
        return picture.result;
      });
      return withImages(result, pngs);
    }
  );

  server.registerTool(
    'tidy_board',
    {
      title: 'Tidy a board',
      description:
        "Straightens a board for the teacher's screen: widgets line up, stop overlapping and stay roughly where they were. Only positions and sizes change: settings and content stay exactly as they are, and locked, pinned or minimized widgets stay put. Returns the new wireframe picture and layout check. The previous version is kept for 30 days; restore_revision undoes it.",
      inputSchema: {
        board_id: z.string().min(1).max(128),
        screen: screenInput,
      },
      annotations: OVERWRITES,
    },
    async ({ board_id, screen }) => {
      let png: Buffer | null = null;
      const result = await run('tidy_board', ctx, async () => {
        assertBoardId(board_id);
        const shape = await resolveBoardScreen(ctx, screen);
        const checkFit = await checksFit(ctx);
        const edit = await tidyBoard(ctx, board_id, shape);
        const picture = editResultOf(edit, shape, checkFit);
        png = picture.png;
        return picture.result;
      });
      const image = png as Buffer | null;
      return withImages(result, image ? [image] : []);
    }
  );
}
