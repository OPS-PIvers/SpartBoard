// URL and layout of the isolated page a Playground Frame loads for a working widget (UI_PLAYGROUND.md D24, D25).

import type { GlobalFeature, WidgetType } from '@/types';
import { FEATURE_DEFAULTS } from '@/config/featureDefaults';
import type { SketchFixture } from '@/types/sketch';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import { findWidgetView } from './widgetViews';
import {
  DRAWER_DEFAULT_WIDTH,
  DRAWER_SHEET_BREAKPOINT,
} from '@/components/settings/drawerConstants';

export const WORKING_WIDGET_PATH = '/playground-widget';

/** Room around the window for the board's tool menu when the widget shows its toolbars. */
export const CHROME_MARGIN = 24;
export const CHROME_TOOLBAR_ROOM = 56;
/** Room under the window for a widget's own floating toolbar, such as Mini Apps or Embed. */
export const WIDGET_TOOLBAR_ROOM = 72;
const SETTINGS_MIN_HEIGHT = 640;
// Narrower pages get the phone bottom sheet (DRAWER_SHEET_BREAKPOINT).
const SETTINGS_MIN_WIDTH = DRAWER_SHEET_BREAKPOINT + 20;

export interface WorkingWidgetParams {
  widgetType: WidgetType;
  fixture: SketchFixture;
  w: number;
  h: number;
  showChrome: boolean;
  showSettings: boolean;
  /** The widget starts selected, so its floating toolbars show. */
  showToolbar: boolean;
  /** A view from widgetViews.ts; null is the widget itself. */
  view: string | null;
  /** Page points clicked in order once the widget loads. */
  clicks?: readonly { x: number; y: number }[];
  /** Preview and feature switches set for this Frame; absent ones keep their default. */
  flags?: FrameFlags;
}

export type FrameFlags = Readonly<Partial<Record<GlobalFeature, boolean>>>;

/** A feature the widget page checked, with its value before the Frame's own switches. */
export interface AskedFlag {
  id: GlobalFeature;
  base: boolean;
}

/** Message the working widget's page posts to its Frame listing the features the widget checked. */
export const FLAGS_ASKED_MESSAGE = 'playground-flags-asked';

export const isFeatureId = (id: unknown): id is GlobalFeature =>
  typeof id === 'string' && Object.hasOwn(FEATURE_DEFAULTS, id);

/** The features in a message from the widget page, or null when the message isn't one. */
export const readFlagsAskedMessage = (data: unknown): AskedFlag[] | null => {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as { type?: unknown; flags?: unknown };
  if (d.type !== FLAGS_ASKED_MESSAGE || !Array.isArray(d.flags)) return null;
  return d.flags.flatMap((f: unknown) => {
    const o = f as { id?: unknown; base?: unknown } | null;
    return o && isFeatureId(o.id) && typeof o.base === 'boolean'
      ? [{ id: o.id, base: o.base }]
      : [];
  });
};

/** Keeps only real feature ids, so a saved Frame never asks the page for an unknown switch. */
export const cleanFlags = (
  flags: Readonly<Record<string, boolean>> | undefined
): FrameFlags | undefined => {
  if (!flags) return undefined;
  const out: Partial<Record<GlobalFeature, boolean>> = {};
  for (const [id, on] of Object.entries(flags))
    if (isFeatureId(id) && typeof on === 'boolean') out[id] = on;
  return Object.keys(out).length ? out : undefined;
};

/** Message a Frame posts into its working widget's page to colour the window. */
export const WINDOW_COLOR_MESSAGE = 'playground-window-color';

/** Message the working widget's page posts to its Frame once it can take a colour. */
export const WINDOW_COLOR_READY = 'playground-window-color-ready';

/** Message a Frame posts into its working widget's page to click the live widget at a page point. */
export const CLICK_AT_MESSAGE = 'playground-click-at';

/** The page's answer: whether anything there responded to the click. */
export const CLICK_AT_RESULT = 'playground-click-at-result';

const HEX = /^#[0-9a-f]{6}$/i;

const point = (x: unknown, y: unknown): { x: number; y: number } | null =>
  typeof x === 'number' &&
  typeof y === 'number' &&
  Number.isFinite(x) &&
  Number.isFinite(y)
    ? { x, y }
    : null;

/** A click request from the Frame, or null when the message isn't one. */
export const readClickAtMessage = (
  data: unknown
): { n: number; x: number; y: number } | null => {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as { type?: unknown; n?: unknown; x?: unknown; y?: unknown };
  const p = point(d.x, d.y);
  if (d.type !== CLICK_AT_MESSAGE || !p || typeof d.n !== 'number') return null;
  return { n: d.n, ...p };
};

/** The page's answer to a click request, or null when the message isn't one. */
export const readClickAtResult = (
  data: unknown
): { n: number; clicked: boolean } | null => {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as { type?: unknown; n?: unknown; clicked?: unknown };
  if (d.type !== CLICK_AT_RESULT || typeof d.n !== 'number') return null;
  return { n: d.n, clicked: d.clicked === true };
};

/** The window colour in a message from the Frame, or null when the message isn't one. */
export const readWindowColorMessage = (
  data: unknown
): { color: string | undefined } | null => {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as { type?: unknown; color?: unknown };
  if (d.type !== WINDOW_COLOR_MESSAGE) return null;
  return {
    color:
      typeof d.color === 'string' && HEX.test(d.color) ? d.color : undefined,
  };
};

const FIXTURES: readonly SketchFixture[] = ['empty', 'typical', 'stress'];
const MAX_CLICKS = 20;
const MIN_SIDE = 80;
const MAX_SIDE = 4000;

export const workingWidgetUrl = (p: WorkingWidgetParams): string => {
  const q = new URLSearchParams({
    type: p.widgetType,
    fixture: p.fixture,
    w: String(Math.round(p.w)),
    h: String(Math.round(p.h)),
    chrome: p.showChrome ? '1' : '0',
    settings: p.showSettings ? '1' : '0',
  });
  if (p.showToolbar) q.set('toolbar', '1');
  if (p.view) q.set('scene', p.view);
  for (const c of p.clicks ?? [])
    q.append('click', `${Math.round(c.x)},${Math.round(c.y)}`);
  for (const [id, on] of Object.entries(cleanFlags(p.flags) ?? {}).sort(
    ([a], [b]) => a.localeCompare(b)
  ))
    q.append(on ? 'on' : 'off', id);
  return `${WORKING_WIDGET_PATH}?${q.toString()}`;
};

const side = (raw: string | null, fallback: number): number => {
  const n = raw === null ? NaN : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(MAX_SIDE, Math.max(MIN_SIDE, Math.round(n)));
};

export type ParsedWorkingWidget =
  { ok: true; params: WorkingWidgetParams } | { ok: false; error: string };

export const parseWorkingWidgetUrl = (search: string): ParsedWorkingWidget => {
  const q = new URLSearchParams(search);
  const type = q.get('type') ?? '';
  if (!Object.hasOwn(WIDGET_DEFAULTS, type)) {
    return { ok: false, error: 'This widget is not available.' };
  }
  const widgetType = type as WidgetType;
  const defaults = WIDGET_DEFAULTS[widgetType];
  const clicks = q
    .getAll('click')
    .slice(0, MAX_CLICKS)
    .flatMap((raw) => {
      const [x, y] = raw.split(',').map(Number);
      const p = point(x, y);
      return p && p.x >= 0 && p.y >= 0 ? [p] : [];
    });
  const flags = cleanFlags(
    Object.fromEntries([
      ...q.getAll('on').map((id) => [id, true] as const),
      ...q.getAll('off').map((id) => [id, false] as const),
    ])
  );
  return {
    ok: true,
    params: {
      widgetType,
      fixture: FIXTURES.find((f) => f === q.get('fixture')) ?? 'typical',
      w: side(q.get('w'), defaults.w ?? 400),
      h: side(q.get('h'), defaults.h ?? 400),
      showChrome: q.get('chrome') !== '0',
      showSettings: q.get('settings') === '1',
      showToolbar: q.get('toolbar') === '1',
      view: findWidgetView(widgetType, q.get('scene'))?.id ?? null,
      ...(clicks.length ? { clicks } : {}),
      ...(flags ? { flags } : {}),
    },
  };
};

/** Where the window sits inside the page, and the page size a Frame gives its iframe. */
type LayoutInput = Pick<
  WorkingWidgetParams,
  'w' | 'h' | 'showChrome' | 'showSettings'
> &
  Partial<Pick<WorkingWidgetParams, 'showToolbar'>>;

export const workingWidgetLayout = (p: LayoutInput) => {
  // The Frame is the window itself; only shown toolbars need room outside it.
  const room = !!p.showToolbar;
  const left = room ? CHROME_MARGIN : 0;
  const top = room ? CHROME_TOOLBAR_ROOM : 0;
  const right = room ? CHROME_MARGIN : 0;
  const bottom = room ? WIDGET_TOOLBAR_ROOM : 0;
  const drawer = p.showSettings ? DRAWER_DEFAULT_WIDTH : 0;
  return {
    windowX: left,
    windowY: top,
    pageW: Math.max(
      left + p.w + right + drawer,
      p.showSettings ? SETTINGS_MIN_WIDTH : 0
    ),
    // The drawer runs the page's full height, so give it room to show its fields.
    pageH: Math.max(
      top + p.h + bottom,
      p.showSettings ? SETTINGS_MIN_HEIGHT : 0
    ),
  };
};

/** Page size the iframe needs for a widget of this size, so the canvas can size the Frame. */
export const workingWidgetFrameSize = (
  p: LayoutInput
): { w: number; h: number } => {
  const layout = workingWidgetLayout(p);
  return { w: layout.pageW, h: layout.pageH };
};
