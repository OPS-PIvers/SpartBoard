export function isEscapeFromWidgetInput(e: KeyboardEvent): boolean {
  const t = e.target;
  if (!isElementNode(t)) return false;
  if (e.key === 'Escape' && t.closest('[data-widget-portal]')) return true;
  if (e.key !== 'Escape') return false;
  return (
    (t.tagName === 'INPUT' ||
      t.tagName === 'TEXTAREA' ||
      t.tagName === 'SELECT' ||
      !!t.isContentEditable) &&
    !!t.closest('[data-draggable-window]')
  );
}

export function scrollMovesAnchor(e: Event, anchor: Element | null): boolean {
  const target = e.target;
  if (!anchor || !isDomNode(target)) return true;
  if (target.nodeType === Node.DOCUMENT_NODE) return true;
  return target.contains(anchor);
}

export function isDomNode(x: unknown): x is Node {
  return (
    typeof x === 'object' &&
    x !== null &&
    typeof (x as Node).nodeType === 'number'
  );
}

export function isElementNode(x: unknown): x is HTMLElement {
  return isDomNode(x) && x.nodeType === 1;
}

export function isTextEntryTarget(x: unknown): boolean {
  if (!isElementNode(x)) return false;
  return (
    x.tagName === 'INPUT' ||
    x.tagName === 'TEXTAREA' ||
    x.tagName === 'SELECT' ||
    x.isContentEditable
  );
}
