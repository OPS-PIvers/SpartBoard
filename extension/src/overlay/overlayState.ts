// What the service worker asks the overlay to draw; checked like any other message (D3).
import {
  parseMarkupShapes,
  parsePictureTarget,
  type PictureTarget,
  type WebTourPictureBytes,
} from '@/components/tours/web/extensionProtocol';
import type { TourMarkupShape, WebTourCheckResult } from '@/types';

export interface OverlayRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A check run's verdict on the current step; `pending` while it is still looking. */
export type OverlayCheck = WebTourCheckResult | 'pending';

/** `armed`, `moved` and `stopped` draw only a small notice chip (WEB_TOURS_HELP_PANEL.md H1-H3). */
export type OverlayStatus =
  | 'wrong-page'
  | 'switch'
  | 'seeking'
  | 'shown'
  | 'fallback'
  | 'done'
  | 'armed'
  | 'moved'
  | 'stopped';

export interface OverlayState {
  title: string;
  /** Plain text, never HTML. */
  text: string;
  current: number;
  total: number;
  status: OverlayStatus;
  /** `top` draws the bar and tip; `target` is a frame holding the target and draws only the spotlight. */
  role: 'top' | 'target';
  /** The target is in this frame, so this overlay lights it. */
  targetHere: boolean;
  /** Learner presses Next instead of acting on the target. */
  observe: boolean;
  picture: WebTourPictureBytes | null;
  /** Set only in check mode (C12). */
  check?: OverlayCheck;
  /** A check that runs itself left this found step to the author: to press it, or to type or choose in it. */
  checkWait?: 'press' | 'value';
  /** A check's problem step can be fixed here: the tip offers Pick the right control. */
  canPick?: true;
  /** Armed only: offer a button that opens the tour's start page. */
  goStart?: boolean;
  /** The next step, shown as soon as this frame finds its target under `token`, before the service worker says so. */
  ahead?: OverlayAhead;
  /** Steps a catch-up passed over, 0-based, drawn hollow on the step bar (TOURS_10X.md P3). */
  skipped?: number[];
  /** Waiting or on another page: Take me back can open the step's page (P5). */
  takeBack?: boolean;
  /** Markup drawn over `picture` (E5); only with a picture. */
  markup?: TourMarkupShape[];
  /** Where the control sits in `picture`, ringed; only with a picture. */
  target?: PictureTarget;
  /** A Message step (X7): a centered tip with no spotlight or picture. */
  message?: boolean;
  /** The site Go opens: on a `switch` tip, or a Message step right before one (X2, X6). */
  go?: string;
}

export interface OverlayAhead {
  token: string;
  title: string;
  text: string;
  observe: boolean;
}

export type OverlayAction =
  'next' | 'back' | 'exit' | 'start' | 'takeBack' | 'go' | 'pick';

const MAX_TEXT = 4000;
const STATUSES: readonly OverlayStatus[] = [
  'wrong-page',
  'switch',
  'seeking',
  'shown',
  'fallback',
  'done',
  'armed',
  'moved',
  'stopped',
];
const CHECKS: readonly OverlayCheck[] = [
  'found',
  'weak',
  'ambiguous',
  'none',
  'pending',
];
const MIMES: readonly WebTourPictureBytes['mime'][] = [
  'image/png',
  'image/jpeg',
  'image/webp',
];

/** A site Go can name: letters, digits, dots, dashes and underscores, with an optional port. */
const HOST = /^[a-z0-9._-]+(:\d+)?$/;
export const isGoHost = (v: string): boolean => v.length <= 253 && HOST.test(v);
const isText = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.length <= max;
const isCount = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 500;

const hasExactKeys = (o: object, keys: readonly string[]) => {
  const own = Object.keys(o);
  return own.length === keys.length && keys.every((k) => own.includes(k));
};

function parsePicture(raw: unknown): WebTourPictureBytes | null | undefined {
  if (raw === null) return null;
  if (
    typeof raw !== 'object' ||
    !hasExactKeys(raw, ['mime', 'data', 'w', 'h'])
  ) {
    return undefined;
  }
  const { mime, data, w, h } = raw as Record<string, unknown>;
  const m = MIMES.find((x) => x === mime);
  if (!m || typeof data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(data))
    return undefined;
  if (typeof w !== 'number' || typeof h !== 'number' || !(w > 0 && h > 0))
    return undefined;
  return { mime: m, data, w, h };
}

const KEYS = [
  'title',
  'text',
  'current',
  'total',
  'status',
  'role',
  'targetHere',
  'observe',
  'picture',
];

function parseAhead(raw: unknown): OverlayAhead | null {
  if (
    typeof raw !== 'object' ||
    raw === null ||
    !hasExactKeys(raw, ['token', 'title', 'text', 'observe'])
  )
    return null;
  const { token, title, text, observe } = raw as Record<string, unknown>;
  if (
    !isText(token, 40) ||
    !isText(title, 200) ||
    !isText(text, MAX_TEXT) ||
    typeof observe !== 'boolean'
  )
    return null;
  return { token, title, text, observe };
}

/** The overlay state, or null when the payload doesn't match the schema exactly. */
export function parseOverlayState(raw: unknown): OverlayState | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const checking = 'check' in raw;
  const offering = 'goStart' in raw;
  const looking = 'ahead' in raw;
  const skipping = 'skipped' in raw;
  const returning = 'takeBack' in raw;
  const marked = 'markup' in raw;
  const aimed = 'target' in raw;
  const messaging = 'message' in raw;
  const going = 'go' in raw;
  const waiting = 'checkWait' in raw;
  const picking = 'canPick' in raw;
  const keys = [
    ...KEYS,
    ...(checking ? ['check'] : []),
    ...(offering ? ['goStart'] : []),
    ...(looking ? ['ahead'] : []),
    ...(skipping ? ['skipped'] : []),
    ...(returning ? ['takeBack'] : []),
    ...(marked ? ['markup'] : []),
    ...(aimed ? ['target'] : []),
    ...(messaging ? ['message'] : []),
    ...(going ? ['go'] : []),
    ...(waiting ? ['checkWait'] : []),
    ...(picking ? ['canPick'] : []),
  ];
  if (!hasExactKeys(raw, keys)) return null;
  const r = raw as Record<string, unknown>;
  if (offering && (typeof r.goStart !== 'boolean' || r.status !== 'armed'))
    return null;
  const check = CHECKS.find((c) => c === r.check);
  if (checking && !check) return null;
  if (
    waiting &&
    (!check || (r.checkWait !== 'press' && r.checkWait !== 'value'))
  )
    return null;
  if (picking && (!check || r.canPick !== true)) return null;
  const ahead = looking ? parseAhead(r.ahead) : null;
  if (looking && !ahead) return null;
  const skipped = r.skipped;
  if (
    skipping &&
    !(
      Array.isArray(skipped) &&
      skipped.length <= 500 &&
      skipped.every((i) => isCount(i))
    )
  )
    return null;
  if (returning && typeof r.takeBack !== 'boolean') return null;
  const markup = marked ? parseMarkupShapes(r.markup) : null;
  if (marked && (!markup || r.picture === null)) return null;
  const target = aimed ? parsePictureTarget(r.target) : null;
  if (aimed && (!target || r.picture === null)) return null;
  if (messaging && typeof r.message !== 'boolean') return null;
  if (going && !(isText(r.go, 253) && HOST.test(r.go))) return null;
  if (r.status === 'switch' && !going) return null;
  const status = STATUSES.find((s) => s === r.status);
  const picture = parsePicture(r.picture);
  if (
    !isText(r.title, 200) ||
    !isText(r.text, MAX_TEXT) ||
    !isCount(r.current) ||
    !isCount(r.total) ||
    r.current < 1 ||
    r.current > r.total ||
    !status ||
    (r.role !== 'top' && r.role !== 'target') ||
    typeof r.targetHere !== 'boolean' ||
    typeof r.observe !== 'boolean' ||
    picture === undefined
  ) {
    return null;
  }
  return {
    title: r.title,
    text: r.text,
    current: r.current,
    total: r.total,
    status,
    role: r.role,
    targetHere: r.targetHere,
    observe: r.observe,
    picture,
    ...(check ? { check } : {}),
    ...(waiting ? { checkWait: r.checkWait as 'press' | 'value' } : {}),
    ...(picking ? { canPick: true as const } : {}),
    ...(offering ? { goStart: r.goStart as boolean } : {}),
    ...(ahead ? { ahead } : {}),
    ...(skipping ? { skipped: skipped as number[] } : {}),
    ...(returning ? { takeBack: r.takeBack as boolean } : {}),
    ...(markup ? { markup } : {}),
    ...(target ? { target } : {}),
    ...(messaging ? { message: r.message as boolean } : {}),
    ...(going ? { go: r.go as string } : {}),
  };
}
