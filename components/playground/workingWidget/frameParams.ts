// URL and layout of the isolated page a Playground Frame loads for a working widget (UI_PLAYGROUND.md D24, D25).

import type { WidgetType } from '@/types';
import type { SketchFixture } from '@/types/sketch';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import { findWidgetView } from './widgetViews';
import {
  DRAWER_DEFAULT_WIDTH,
  DRAWER_SHEET_BREAKPOINT,
} from '@/components/settings/drawerConstants';

export const WORKING_WIDGET_PATH = '/playground-widget';

/** The page colour around a working widget's window when its chrome shows. */
export const WORKING_WIDGET_BACKGROUND = 'bg-slate-800';

/** Room around the window for its selection outline and toolbar when chrome shows. */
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
}

/** Message a Frame posts into its working widget's page to colour the window. */
export const WINDOW_COLOR_MESSAGE = 'playground-window-color';

/** Message the working widget's page posts to its Frame once it can take a colour. */
export const WINDOW_COLOR_READY = 'playground-window-color-ready';

const HEX = /^#[0-9a-f]{6}$/i;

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
  const room = p.showChrome || !!p.showToolbar;
  const left = room ? CHROME_MARGIN : 0;
  const top = room ? CHROME_TOOLBAR_ROOM : 0;
  const right = room ? CHROME_MARGIN : 0;
  const bottom = p.showToolbar
    ? WIDGET_TOOLBAR_ROOM
    : p.showChrome
      ? CHROME_MARGIN
      : 0;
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
