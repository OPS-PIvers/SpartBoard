/**
 * Returns true when a KeyboardEvent originates from an element inside a
 * DraggableWindow widget or a portaled widget dialog. Modal Escape handlers
 * should skip closing when this returns true — the Escape belongs to the
 * widget's own UI, not the outer modal.
 *
 * Two zones are recognised:
 *
 * [data-widget-portal] — portaled widget dialogs (e.g. PromptDialog).
 *   Any element inside the portal returns true for the Escape key: the portal
 *   owns the Escape interaction regardless of which element is focused. A
 *   button-focused Escape should dismiss the dialog, not the outer modal.
 *   Other keys (e.g. Enter) are NOT blocked so system dialogs can still
 *   receive Enter-to-confirm while a widget portal is open.
 *
 * [data-draggable-window] — non-portaled widget content. Only text-input
 *   elements (INPUT / TEXTAREA / SELECT / contentEditable) return true here.
 *   Buttons inside a DraggableWindow that are not in a portal may legitimately
 *   allow outer modal Escape, so they are excluded.
 *
 * Capture-phase handlers (e.g. StarterPackConfigurationModal) must call this
 * guard directly because they fire before DraggableWindow's
 * stopImmediatePropagation. Bubble-phase handlers rely on that
 * stopImmediatePropagation for the common path.
 *
 * NOTE: returns without stopImmediatePropagation even when a capture-phase
 * caller (captureEscape=true Modal) is in use. No production caller currently
 * passes captureEscape; if one does in future, revisit whether widget-input
 * Escape should still propagate past that modal.
 */
export function isEscapeFromWidgetInput(e: KeyboardEvent): boolean {
  const t = e.target;
  if (!isElementNode(t)) return false;
  // Escape from inside a portaled widget dialog belongs to the dialog.
  // Enter and other keys are NOT blocked so system dialogs (AlertDialog etc.)
  // can still receive Enter-to-confirm while a widget portal is open.
  if (e.key === 'Escape' && t.closest('[data-widget-portal]')) return true;
  // For non-portaled widget elements, only text inputs need Escape protection.
  if (e.key !== 'Escape') return false;
  return (
    (t.tagName === 'INPUT' ||
      t.tagName === 'TEXTAREA' ||
      t.tagName === 'SELECT' ||
      !!t.isContentEditable) &&
    !!t.closest('[data-draggable-window]')
  );
}

/** True when a scroll event could have moved `anchor`: a page scroll, or a scroll of a container around it. */
export function scrollMovesAnchor(e: Event, anchor: Element | null): boolean {
  const target = e.target;
  if (!anchor || !isDomNode(target)) return true;
  if (target.nodeType === Node.DOCUMENT_NODE) return true;
  return target.contains(anchor);
}

// `instanceof` fails for nodes made in a popped-out window, which has its own realm.
/** True for any DOM node, from this window or a popped-out one. */
export function isDomNode(x: unknown): x is Node {
  return (
    typeof x === 'object' &&
    x !== null &&
    typeof (x as Node).nodeType === 'number'
  );
}

/** True for any element, from this window or a popped-out one. */
export function isElementNode(x: unknown): x is HTMLElement {
  return isDomNode(x) && x.nodeType === 1;
}

/** True when a key press lands in a text field, select or editable area. */
export function isTextEntryTarget(x: unknown): boolean {
  if (!isElementNode(x)) return false;
  return (
    x.tagName === 'INPUT' ||
    x.tagName === 'TEXTAREA' ||
    x.tagName === 'SELECT' ||
    x.isContentEditable
  );
}
