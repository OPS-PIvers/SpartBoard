// The working widget's page makes an edited Frame's changes to its own live widget, so Preview shows them while it runs.
import type { LiveEdit } from '../liveEdits';

/** Message a Frame posts into its working widget's page with the edits to show. */
export const LIVE_EDITS_MESSAGE = 'playground-live-edits';

const PATH = /^\/\d+[a-z][a-z0-9-]*(\/\d+[a-z][a-z0-9-]*)*(#\d+|~)?$/;
const CSS_VALUE_BAD = /url\(|image-set\(|expression\(|[;\\{}<>]/i;
const MAX_EDITS = 400;

/** CSS properties each Piece style key sets on the page. */
const KEY_PROPS: Record<string, readonly string[]> = {
  bg: ['background-color', 'background-image'],
  textColor: ['color'],
  border: ['top', 'right', 'bottom', 'left'].flatMap((s) => [
    `border-${s}-width`,
    `border-${s}-style`,
    `border-${s}-color`,
  ]),
  radius: [
    'border-top-left-radius',
    'border-top-right-radius',
    'border-bottom-right-radius',
    'border-bottom-left-radius',
  ],
  shadow: ['box-shadow'],
  padding: ['padding-top', 'padding-right', 'padding-bottom', 'padding-left'],
  font: ['font-family'],
  textSize: ['font-size', 'line-height'],
  weight: ['font-weight'],
  align: ['text-align'],
  case: ['text-transform'],
  tracking: ['letter-spacing'],
  leading: ['line-height'],
  overflow: ['overflow-x', 'overflow-y'],
  wrap: ['white-space', 'text-overflow'],
  decoration: ['text-decoration-line'],
  opacity: ['opacity'],
  outline: [
    'outline-width',
    'outline-style',
    'outline-color',
    'outline-offset',
  ],
  fill: ['fill'],
  stroke: ['stroke-width'],
  backdrop: ['backdrop-filter'],
  turn: ['rotate', 'scale', 'transform', 'zoom'],
};

/** Keys words inside an element can take without changing the element's box. */
const WORD_KEYS = new Set([
  'textColor',
  'font',
  'textSize',
  'weight',
  'align',
  'case',
  'tracking',
  'leading',
  'decoration',
  'wrap',
]);

const num = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 100_000;

const readEdit = (v: unknown): LiveEdit | null => {
  if (typeof v !== 'object' || v === null) return null;
  const d = v as Record<string, unknown>;
  if (typeof d.path !== 'string' || d.path.length > 2000 || !PATH.test(d.path))
    return null;
  const out: LiveEdit = { path: d.path };
  if (typeof d.text === 'string') out.text = d.text.slice(0, 5000);
  if (d.hide === true) out.hide = true;
  const size = d.size as { w?: unknown; h?: unknown } | undefined;
  if (size && num(size.w) && num(size.h) && size.w >= 0 && size.h >= 0)
    out.size = { w: size.w, h: size.h };
  const move = d.move as { dx?: unknown; dy?: unknown } | undefined;
  if (move && num(move.dx) && num(move.dy))
    out.move = { dx: move.dx, dy: move.dy };
  const look = d.look as
    { className?: unknown; style?: unknown; keys?: unknown } | undefined;
  if (
    look &&
    typeof look.className === 'string' &&
    look.className.length < 4000 &&
    Array.isArray(look.keys)
  ) {
    const style: Record<string, string> = {};
    if (typeof look.style === 'object' && look.style !== null)
      for (const [k, val] of Object.entries(look.style))
        if (
          /^[a-zA-Z]+$/.test(k) &&
          typeof val === 'string' &&
          val.length < 500 &&
          !CSS_VALUE_BAD.test(val)
        )
          style[k] = val;
    const keys = look.keys.filter(
      (k): k is string => typeof k === 'string' && Object.hasOwn(KEY_PROPS, k)
    );
    if (keys.length) out.look = { className: look.className, style, keys };
  }
  return out;
};

/** The edits in a message from the Frame, or null when the message isn't one. */
export const readLiveEditsMessage = (data: unknown): LiveEdit[] | null => {
  if (typeof data !== 'object' || data === null) return null;
  const d = data as { type?: unknown; edits?: unknown };
  if (d.type !== LIVE_EDITS_MESSAGE || !Array.isArray(d.edits)) return null;
  return d.edits
    .slice(0, MAX_EDITS)
    .map(readEdit)
    .filter((e): e is LiveEdit => e !== null);
};

interface Target {
  edit: LiveEdit;
  el: Element;
  /** A child text node, or 'words' for all the words inside the element. */
  words?: Text | 'words';
  depth: number;
}

/** The element a path names on this page, when every step still matches. */
export const resolvePath = (
  doc: Document,
  path: string
): { el: Element; node?: number; inner?: boolean } | null => {
  const m = /^(.*?)(#(\d+)|~)?$/.exec(path);
  if (!m) return null;
  let el: Element | null = doc.body;
  for (const step of m[1].split('/').filter(Boolean)) {
    const s = /^(\d+)(.+)$/.exec(step);
    const child: Element | undefined = s
      ? el?.children[Number(s[1])]
      : undefined;
    if (!s || !child || child.localName !== s[2]) return null;
    el = child;
  }
  if (!el || el === doc.body) return null;
  return {
    el,
    ...(m[3] !== undefined ? { node: Number(m[3]) } : {}),
    ...(m[2] === '~' ? { inner: true } : {}),
  };
};

const textNodes = (el: Element): Text[] => {
  const out: Text[] = [];
  const walker = el.ownerDocument.createTreeWalker(el, 4);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n as Text);
  return out;
};

/** The words go in the first text that shows; the rest empty, so the element's own markup stays. */
const setWords = (nodes: Text[], text: string) => {
  const first = nodes.findIndex((n) => n.data.trim());
  nodes.forEach((n, i) => {
    const next = i === Math.max(0, first) ? text : '';
    if (n.data !== next) n.data = next;
  });
};

/** How many screen pixels one of the element's CSS pixels covers. */
const scaleOf = (el: Element): number => {
  let at: Element | null = el;
  while (at && !(typeof (at as HTMLElement).offsetWidth === 'number'))
    at = at.parentElement;
  const h = at as HTMLElement | null;
  if (!h || !h.offsetWidth) return 1;
  const k = h.getBoundingClientRect().width / h.offsetWidth;
  return k > 0 && Number.isFinite(k) ? k : 1;
};

type Saved = Map<string, [string, string]>;

/** Keeps the edits on the live widget as it changes; returns a function that takes them off. */
export function applyLiveEdits(doc: Document, edits: readonly LiveEdit[]) {
  const view = doc.defaultView;
  if (!view || !edits.length) return () => undefined;
  const saved = new Map<HTMLElement | SVGElement, Saved>();
  const set = (el: Element, prop: string, value: string) => {
    const s = (el as HTMLElement).style;
    if (!s) return;
    let mine = saved.get(el as HTMLElement);
    if (!mine) {
      mine = new Map<string, [string, string]>();
      saved.set(el as HTMLElement, mine);
    }
    if (!mine.has(prop))
      mine.set(prop, [s.getPropertyValue(prop), s.getPropertyPriority(prop)]);
    s.setProperty(prop, value, 'important');
  };
  /** Takes the edits off; `keepStill` leaves transitions off, so the next read isn't mid-ease. */
  const restore = (keepStill = false) => {
    for (const [el, props] of saved) {
      for (const [prop, [value, priority]] of props) {
        if (keepStill && prop === 'transition-property') continue;
        if (value) el.style.setProperty(prop, value, priority);
        else el.style.removeProperty(prop);
      }
      if (keepStill && props.has('transition-property')) {
        const kept = props.get('transition-property');
        props.clear();
        if (kept) props.set('transition-property', kept);
      }
    }
    if (!keepStill) saved.clear();
  };

  // One hidden element reads what a Piece's classes come to on this page.
  const probe = doc.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText =
    'position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none';
  const lookCss = (look: NonNullable<LiveEdit['look']>, only?: Set<string>) => {
    probe.className = look.className;
    probe.removeAttribute('style');
    probe.style.cssText =
      'position:fixed;left:-10000px;top:0;visibility:hidden;pointer-events:none';
    for (const [k, v] of Object.entries(look.style))
      (probe.style as unknown as Record<string, string>)[k] = v;
    const cs = view.getComputedStyle(probe);
    const out: [string, string][] = [];
    for (const key of look.keys) {
      if (only && !only.has(key)) continue;
      for (const prop of KEY_PROPS[key] ?? []) {
        const v = cs.getPropertyValue(prop);
        if (v) out.push([prop, v]);
      }
    }
    return out;
  };

  const pass = () => {
    restore(true);
    const targets: Target[] = [];
    for (const edit of edits) {
      const r = resolvePath(doc, edit.path);
      if (!r) continue;
      let words: Target['words'];
      if (r.node !== undefined) {
        const n = r.el.childNodes[r.node];
        if (!n || n.nodeType !== 3) continue;
        words = n as Text;
      } else if (r.inner) words = 'words';
      targets.push({
        edit,
        el: r.el,
        ...(words ? { words } : {}),
        depth: edit.path.split('/').length,
      });
    }
    // A sized or moved part jumps to its new box; an eased change would be read halfway.
    for (const t of targets)
      if ((t.edit.move || t.edit.size) && !t.words)
        set(t.el, 'transition-property', 'none');
    // Where each moved part sits before any edit, so a move adds to it.
    const natural = new Map<Target, DOMRect>();
    for (const t of targets)
      if (t.edit.move && !t.words) natural.set(t, t.el.getBoundingClientRect());

    doc.body.appendChild(probe);
    try {
      for (const t of targets) {
        const { edit, el } = t;
        if (edit.text !== undefined) {
          const n = t.words;
          if (n && n !== 'words') {
            if (n.data !== edit.text) n.data = edit.text;
          } else setWords(textNodes(el), edit.text);
        }
        if (edit.hide) set(el, 'visibility', 'hidden');
        // Words alone take their text look from the element around them.
        if (edit.look) {
          const css = lookCss(edit.look, t.words ? WORD_KEYS : undefined);
          for (const [prop, v] of css) set(el, prop, v);
        }
        if (edit.size && !t.words) {
          const k = scaleOf(el);
          set(el, 'box-sizing', 'border-box');
          set(el, 'width', `${edit.size.w / k}px`);
          set(el, 'height', `${edit.size.h / k}px`);
          set(el, 'min-width', '0px');
          set(el, 'min-height', '0px');
          set(el, 'max-width', 'none');
          set(el, 'max-height', 'none');
          set(el, 'flex', 'none');
        }
      }
    } finally {
      probe.remove();
    }
    // Outer parts first, so a part inside a moved one lands from where its parent now puts it.
    for (const t of [...natural.keys()].sort((a, b) => a.depth - b.depth)) {
      const start = natural.get(t);
      const move = t.edit.move;
      if (!start || !move) continue;
      const now = t.el.getBoundingClientRect();
      const dx = start.left + move.dx - now.left;
      const dy = start.top + move.dy - now.top;
      if (Math.abs(dx) < 0.25 && Math.abs(dy) < 0.25) continue;
      const k = scaleOf(t.el.parentElement ?? t.el);
      const own = view.getComputedStyle(t.el).translate;
      const [ox = '0px', oy = '0px'] =
        own && own !== 'none' ? own.split(/\s+/) : [];
      set(
        t.el,
        'translate',
        `calc(${ox} + ${dx / k}px) calc(${oy} + ${dy / k}px)`
      );
    }
  };

  let frame = 0;
  const schedule = () => {
    if (frame) return;
    frame = view.requestAnimationFrame(() => {
      frame = 0;
      observer.disconnect();
      pass();
      observer.observe(doc.body, OBSERVE);
    });
  };
  const OBSERVE: MutationObserverInit = {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['class'],
  };
  const observer = new view.MutationObserver(schedule);
  pass();
  observer.observe(doc.body, OBSERVE);
  view.addEventListener('resize', schedule);
  return () => {
    observer.disconnect();
    view.removeEventListener('resize', schedule);
    if (frame) view.cancelAnimationFrame(frame);
    restore();
  };
}
