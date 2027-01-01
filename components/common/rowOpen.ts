import type React from 'react';

export const ROW_OPEN_STRETCH =
  "after:absolute after:inset-0 after:rounded-lg after:content-['']";

export const ROW_OPEN_INNER_CONTROLS =
  '[&_a]:relative [&_a]:z-10 [&_button]:relative [&_button]:z-10 [&_input]:relative [&_input]:z-10 [&_[title]]:relative [&_[title]]:z-10';

const OWN_ACTION = 'a, button, input, select, textarea, label, [role="menu"]';

export const openOnRowClick =
  (open: () => void) => (e: React.MouseEvent<HTMLElement>) => {
    const target = e.target as Element;
    if (!e.currentTarget.contains(target) || target.closest(OWN_ACTION)) return;
    open();
  };
