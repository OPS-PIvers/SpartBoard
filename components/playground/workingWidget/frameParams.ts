import type { GlobalFeature, WidgetType } from '@/types';
import { FEATURE_DEFAULTS } from '@/config/featureDefaults';
import type { SketchFixture } from '@/functions/src/shared/sketch/types';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import { findWidgetView } from './widgetViews';
import {
  DRAWER_DEFAULT_WIDTH,
  DRAWER_SHEET_BREAKPOINT,
} from '@/components/settings/drawerConstants';

export const WORKING_WIDGET_PATH = '/playground-widget';

export const CHROME_MARGIN = 24;
export const CHROME_TOOLBAR_ROOM = 56;
export const WIDGET_TOOLBAR_ROOM = 72;
const SETTINGS_MIN_HEIGHT = 640;
const SETTINGS_MIN_WIDTH = DRAWER_SHEET_BREAKPOINT + 20;

export interface WorkingWidgetParams {
  widgetType: WidgetType;
  fixture: SketchFixture;
  w: number;
  h: number;
  showChrome: boolean;
  showSettings: boolean;
  showToolbar: boolean;
  view: string | null;
  clicks?: readonly { x: number; y: number }[];
  flags?: FrameFlags;
}

export type FrameFlags = Readonly<Partial<Record<GlobalFeature, boolean>>>;

export interface AskedFlag {
  id: GlobalFeature;
  base: boolean;
}

export const FLAGS_ASKED_MESSAGE = 'playground-flags-asked';

export const isFeatureId = (id: unknown): id is GlobalFeature =>
  typeof id === 'string' && Object.hasOwn(FEATURE_DEFAULTS, id);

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

export const cleanFlags = (
  flags: Readonly<Record<string, boolean>> | undefined
): FrameFlags | undefined => {
  if (!flags) return undefined;
  const out: Partial<Record<GlobalFeature, boolean>> = {};
  for (const [id, on] of Object.entries(flags))
    if (isFeatureId(id) && typeof on === 'boolean') out[id] = on;
  return Object.keys(out).length ? out : undefined;
};

export const WINDOW_COLOR_MESSAGE = 'playground-window-color';

export const WINDOW_COLOR_READY = 'playground-window-color-ready';

export const CLICK_AT_MESSAGE = 'playground-click-at';

export const CLICK_AT_RESULT = 'playground-click-at-result';

const HEX = /^#[0-9a-f]{6}$/i;

const point = (x: unknown, y: unknown): { x: number; y: number } | null =>
  typeof x === 'number' &&
  typeof y === 'number' &&
  Number.isFinite(x) &&
  Number.isFinite(y)
    ? { x, y }
    : null;

export const readClickAtMessage = (
  data: unknown
): { n: number; x: number; y: number } | null => {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as { type?: unknown; n?: unknown; x?: unknown; y?: unknown };
  const p = point(d.x, d.y);
  if (d.type !== CLICK_AT_MESSAGE || !p || typeof d.n !== 'number') return null;
  return { n: d.n, ...p };
};

export const readClickAtResult = (
  data: unknown
): { n: number; clicked: boolean } | null => {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as { type?: unknown; n?: unknown; clicked?: unknown };
  if (d.type !== CLICK_AT_RESULT || typeof d.n !== 'number') return null;
  return { n: d.n, clicked: d.clicked === true };
};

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

type LayoutInput = Pick<
  WorkingWidgetParams,
  'w' | 'h' | 'showChrome' | 'showSettings'
> &
  Partial<Pick<WorkingWidgetParams, 'showToolbar'>>;

export const workingWidgetLayout = (p: LayoutInput) => {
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
    pageH: Math.max(
      top + p.h + bottom,
      p.showSettings ? SETTINGS_MIN_HEIGHT : 0
    ),
  };
};

export const workingWidgetFrameSize = (
  p: LayoutInput
): { w: number; h: number } => {
  const layout = workingWidgetLayout(p);
  return { w: layout.pageW, h: layout.pageH };
};
