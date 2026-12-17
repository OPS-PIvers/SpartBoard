import type { LinkTarget, WidgetType } from '@/types';

/** Widgets whose library items a link can open, and the Firestore collection under `users/{uid}` that holds them. */
export const LINKABLE_LIBRARIES: Readonly<
  Partial<Record<WidgetType, { collection: string; key: string }>>
> = {
  quiz: { collection: 'quizzes', key: 'selectedQuizId' },
  'video-activity': {
    collection: 'video_activities',
    key: 'selectedActivityId',
  },
  flashcards: { collection: 'flashcard_sets', key: 'presentSetId' },
  'guided-learning': { collection: 'guided_learning', key: 'playerSetId' },
  'activity-wall': {
    collection: 'activity_wall_activities',
    key: 'activeActivityId',
  },
  miniApp: { collection: 'miniapps', key: 'activeApp' },
};

export const hasLinkableLibrary = (type: WidgetType): boolean =>
  Object.prototype.hasOwnProperty.call(LINKABLE_LIBRARIES, type);

/** A typed web address as a safe http(s) URL, adding https:// when none is given; null when it isn't one. */
export function normalizeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed)
    ? trimmed
    : `https://${trimmed.replace(/^\/+/, '')}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname.includes('.') && url.hostname !== 'localhost')
      return null;
    return url.href;
  } catch {
    return null;
  }
}

/** The id of the library item a widget config shows, if any. */
export function widgetItemId(
  type: WidgetType,
  config: Record<string, unknown> | undefined
): string | null {
  const ref = LINKABLE_LIBRARIES[type];
  const value = ref ? config?.[ref.key] : undefined;
  if (value && typeof value === 'object') {
    const id = (value as { id?: unknown }).id;
    return typeof id === 'string' && id ? id : null;
  }
  return typeof value === 'string' && value ? value : null;
}

/** Hover text for a link: the address, or the widget and item it opens. */
export function linkTargetTitle(
  target: LinkTarget,
  toolLabel: (type: WidgetType) => string
): string {
  if (target.kind === 'url') return target.url;
  const widget = toolLabel(target.widgetType);
  return target.itemId
    ? `${widget}: ${target.itemTitle ?? 'Untitled'}`
    : widget;
}

const ATTR_WIDGET = 'data-link-widget';
const ATTR_ITEM = 'data-link-item';
const ATTR_TITLE = 'data-link-title';
/** href on a Text note link that opens a widget; clicks never follow it. */
export const WIDGET_LINK_HREF = '#spartboard-widget';

/** Writes a link target onto a note's `<a>`. */
export function applyTargetToAnchor(
  anchor: HTMLAnchorElement,
  target: LinkTarget
): void {
  anchor.removeAttribute(ATTR_WIDGET);
  anchor.removeAttribute(ATTR_ITEM);
  anchor.removeAttribute(ATTR_TITLE);
  if (target.kind === 'url') {
    anchor.setAttribute('href', target.url);
    anchor.setAttribute('target', '_blank');
    anchor.setAttribute('rel', 'noopener noreferrer');
    return;
  }
  anchor.setAttribute('href', WIDGET_LINK_HREF);
  anchor.removeAttribute('target');
  anchor.removeAttribute('rel');
  anchor.setAttribute(ATTR_WIDGET, target.widgetType);
  if (target.itemId) {
    anchor.setAttribute(ATTR_ITEM, target.itemId);
    anchor.setAttribute(ATTR_TITLE, target.itemTitle ?? '');
  }
}

/** Reads the link target from a note's `<a>`; null when it holds no usable link. */
export function targetFromAnchor(anchor: Element): LinkTarget | null {
  const widgetType = anchor.getAttribute(ATTR_WIDGET);
  if (widgetType) {
    const itemId = anchor.getAttribute(ATTR_ITEM);
    return {
      kind: 'widget',
      widgetType: widgetType as WidgetType,
      ...(itemId
        ? {
            itemId,
            itemTitle: anchor.getAttribute(ATTR_TITLE) ?? '',
          }
        : {}),
    };
  }
  const url = normalizeUrl(anchor.getAttribute('href') ?? '');
  return url ? { kind: 'url', url } : null;
}

/** A task's text split into plain runs and linked runs, each link at the first place its words appear. */
export function splitLinkedText(
  text: string,
  links: readonly { text: string; target: LinkTarget }[] | undefined
): { text: string; target?: LinkTarget }[] {
  if (!links?.length) return [{ text }];
  const spans: { start: number; end: number; target: LinkTarget }[] = [];
  for (const link of links) {
    if (!link.text) continue;
    let from = 0;
    while (from <= text.length) {
      const start = text.indexOf(link.text, from);
      if (start < 0) break;
      const end = start + link.text.length;
      if (!spans.some((s) => start < s.end && end > s.start)) {
        spans.push({ start, end, target: link.target });
        break;
      }
      from = start + 1;
    }
  }
  spans.sort((a, b) => a.start - b.start);
  const parts: { text: string; target?: LinkTarget }[] = [];
  let at = 0;
  for (const span of spans) {
    if (span.start > at) parts.push({ text: text.slice(at, span.start) });
    parts.push({ text: text.slice(span.start, span.end), target: span.target });
    at = span.end;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}
