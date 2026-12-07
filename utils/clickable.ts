// What counts as clickable in a working widget page, for Unpack and the Packed test click.

const CLICKABLE = [
  'button',
  'a[href]',
  'summary',
  'select',
  'label',
  'input:not([type="hidden"])',
  'textarea',
  '[role="button"]',
  '[role="link"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
  '[role="option"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="switch"]',
].join(',');

const disabled = (el: Element): boolean =>
  el.hasAttribute('disabled') || el.getAttribute('aria-disabled') === 'true';

/** The element itself is a control, or starts a pointer cursor its parent doesn't have. */
export function isClickable(
  el: Element,
  cs: CSSStyleDeclaration,
  view: Window
): boolean {
  if (disabled(el)) return false;
  if (el.matches(CLICKABLE)) return true;
  if (cs.cursor !== 'pointer') return false;
  const parent = el.parentElement;
  return !parent || view.getComputedStyle(parent).cursor !== 'pointer';
}

/** The control a click at this element would reach, or null when nothing there responds. */
export function clickableAncestor(el: Element, view: Window): Element | null {
  const control = el.closest(CLICKABLE);
  if (control) return disabled(control) ? null : control;
  return view.getComputedStyle(el).cursor === 'pointer' ? el : null;
}
