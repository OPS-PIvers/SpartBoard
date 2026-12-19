import React from 'react';

export function handleRadioGroupKeyDown<O>(
  e: React.KeyboardEvent<HTMLElement>,
  options: readonly O[],
  onSelect: (option: O) => void
): void {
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
