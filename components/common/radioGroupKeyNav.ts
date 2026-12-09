import React from 'react';

// Roving-tabindex arrow-key nav for a `role="radiogroup"`/`role="tablist"` of `radio`/`tab` buttons — the one tablist key handler, shared by SegmentedControl, SegmentedTabs, EditorTabs and the widget settings primitives, generalized over the option list.
export function handleRadioGroupKeyDown<O>(
  e: React.KeyboardEvent<HTMLElement>,
  options: readonly O[],
  onSelect: (option: O) => void
): void {
  // WAI-ARIA's radiogroup pattern treats Down/Up as equivalent to Right/Left, which matters for grid-laid-out groups.
  const key =
    e.key === 'ArrowDown'
      ? 'ArrowRight'
      : e.key === 'ArrowUp'
        ? 'ArrowLeft'
        : e.key;
  if (
    key !== 'ArrowRight' &&
    key !== 'ArrowLeft' &&
    key !== 'Home' &&
    key !== 'End'
  )
    return;
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  // Keys typed in a text field inside the group (e.g. a hex input) belong to that field.
  if (
    e.target instanceof Element &&
    e.target.closest('input, textarea, select, [contenteditable]')
  )
    return;
  const all = Array.from(
    e.currentTarget.querySelectorAll<HTMLButtonElement>(
      '[role="radio"], [role="tab"]'
    )
  );
  // Disabled options are skipped; `options` stays index-aligned with `all`.
  const nodes = all.filter(
    (n) => n.getAttribute('aria-disabled') !== 'true' && !n.disabled
  );
  const pick = (node: HTMLButtonElement) => options[all.indexOf(node)];
  if (nodes.length === 0) return;
  e.preventDefault();
  const idx = nodes.indexOf(document.activeElement as HTMLButtonElement);
  const safeIdx = idx < 0 ? 0 : idx;
  let nextIdx: number;
  if (key === 'Home') nextIdx = 0;
  else if (key === 'End') nextIdx = nodes.length - 1;
  else if (key === 'ArrowRight') nextIdx = (safeIdx + 1) % nodes.length;
  else nextIdx = (safeIdx - 1 + nodes.length) % nodes.length;
  const next = nodes[nextIdx];
  const option = next ? pick(next) : undefined;
  if (option === undefined) return;
  next.focus();
  onSelect(option);
}
