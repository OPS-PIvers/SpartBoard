import type { WebTourAction, WebTourLocator } from '@/types';
import { roleOf } from '@/components/tours/resolveTourAnchor';
import { scrubCapturedText } from '@/components/tours/web/studentData';
import { nearestHeading, stableAttrsOf, UNSTABLE } from '../playback/clues';

export interface CapturedTarget {
  action: WebTourAction;
  locator: Omit<WebTourLocator, 'frames' | 'box'>;
  rect: { x: number; y: number; width: number; height: number };
  viewport: { w: number; h: number };
}

const CLICKABLE =
  'a[href], button, input, select, textarea, summary, label, [role], [tabindex], [onclick], [contenteditable="true"]';
const MAX_CSS_DEPTH = 4;

export function targetOf(el: Element): Element {
  return el.closest(CLICKABLE) ?? el;
}

const stableId = (el: Element): string | null => {
  const id = el.id;
  return id && !UNSTABLE.test(id) && id.length <= 40 ? id : null;
};

const stableClasses = (el: Element): string[] =>
  Array.from(el.classList)
    .filter((c) => !UNSTABLE.test(c) && c.length <= 30)
    .slice(0, 2);

const cssEscape = (s: string) =>
  typeof CSS !== 'undefined' && CSS.escape
    ? CSS.escape(s)
    : s.replace(/[^\w-]/g, '\\$&');

const stepSelector = (el: Element): string => {
  const id = stableId(el);
  if (id) return `#${cssEscape(id)}`;
  let sel = el.tagName.toLowerCase();
  for (const c of stableClasses(el)) sel += `.${cssEscape(c)}`;
  const parent = el.parentElement;
  if (parent) {
    const same = Array.from(parent.children).filter(
      (c) => c.tagName === el.tagName
    );
    if (same.length > 1) sel += `:nth-of-type(${same.indexOf(el) + 1})`;
  }
  return sel;
};

export function shortCssPath(el: Element): string {
  const parts: string[] = [];
  for (
    let node: Element | null = el;
    node && node.tagName !== 'HTML' && parts.length < MAX_CSS_DEPTH;
    node = node.parentElement
  ) {
    const part = stepSelector(node);
    parts.unshift(part);
    if (part.startsWith('#')) break;
  }
  return parts.join(' > ');
}

const FIELD_ROLES = new Set(['textbox', 'searchbox', 'combobox', 'listbox']);

const isField = (el: Element): boolean =>
  el instanceof HTMLInputElement ||
  el instanceof HTMLTextAreaElement ||
  el instanceof HTMLSelectElement ||
  (el as HTMLElement).isContentEditable ||
  el.getAttribute('contenteditable') === 'true' ||
  FIELD_ROLES.has(el.getAttribute('role') ?? '');

const labelText = (el: Element): string => {
  const labels = (el as HTMLInputElement).labels;
  return labels?.[0]?.textContent ?? '';
};

const actionOf = (el: Element): WebTourAction => {
  if (el instanceof HTMLSelectElement) return 'select';
  if (el instanceof HTMLTextAreaElement) return 'type';
  if (el instanceof HTMLInputElement) {
    const t = el.type;
    if (['button', 'submit', 'reset', 'checkbox', 'radio', 'image'].includes(t))
      return 'click';
    return 'type';
  }
  if (
    (el as HTMLElement).isContentEditable ||
    el.getAttribute('contenteditable') === 'true' ||
    ['textbox', 'searchbox'].includes(el.getAttribute('role') ?? '')
  )
    return 'type';
  return 'click';
};

const NAMED_BY_CONTENT =
  'a[href], button, summary, label, h1, h2, h3, h4, h5, h6, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"], [role="option"], [role="checkbox"], [role="radio"], [role="switch"], [role="treeitem"], [role="heading"]';

const textRunsOutsideFields = (el: Element): string[] => {
  const runs: string[] = [];
  const walk = (node: Element) => {
    if (isField(node) || node.matches('script, style')) return;
    for (const child of Array.from(node.childNodes)) {
      if (child instanceof Element) walk(child);
      else if (child.nodeType === Node.TEXT_NODE)
        runs.push(child.textContent ?? '');
    }
  };
  walk(el);
  return runs;
};

const visibleText = (el: Element): string => {
  const runs = textRunsOutsideFields(el);
  const labels = runs.filter((run) => run.trim());
  if (!el.matches(NAMED_BY_CONTENT) && labels.length > 1) return '';
  return runs.join('');
};

const nameOf = (el: Element): string => {
  if (isField(el))
    return (
      el.getAttribute('aria-label') ||
      labelText(el) ||
      el.getAttribute('placeholder') ||
      el.getAttribute('aria-placeholder') ||
      ''
    );
  const labelledBy = el.getAttribute('aria-labelledby');
  const byIds = labelledBy
    ? labelledBy
        .split(/\s+/)
        .map((id) => el.ownerDocument.getElementById(id)?.textContent ?? '')
        .join(' ')
        .trim()
    : '';
  return (
    el.getAttribute('aria-label') ||
    byIds ||
    el.getAttribute('title') ||
    el.getAttribute('alt') ||
    visibleText(el)
  );
};

export function captureTarget(clicked: Element): CapturedTarget {
  const el = targetOf(clicked);
  const view = el.ownerDocument.defaultView;
  const r = el.getBoundingClientRect();
  const role = roleOf(el) ?? undefined;
  const name = scrubCapturedText(nameOf(el)) || undefined;
  const text = scrubCapturedText(visibleText(el));
  const css = shortCssPath(el);
  const heading = nearestHeading(el);
  const pageTitle = scrubCapturedText(el.ownerDocument.title);
  const attrs = stableAttrsOf(el);
  return {
    action: actionOf(el),
    locator: {
      ...(role ? { role } : {}),
      ...(name ? { name } : {}),
      ...(text && text.toLowerCase() !== name?.toLowerCase() ? { text } : {}),
      ...(css ? { css } : {}),
      ...(heading ? { heading } : {}),
      ...(pageTitle ? { pageTitle } : {}),
      ...(Object.keys(attrs).length ? { attrs } : {}),
    },
    rect: { x: r.x, y: r.y, width: r.width, height: r.height },
    viewport: { w: view?.innerWidth ?? 0, h: view?.innerHeight ?? 0 },
  };
}
