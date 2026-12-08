import { useState } from 'react';

/** True only for the editor key that opened from closed (null = closed); later remounts skip the entrance. */
export const useOpenEntrance = (key: string | null): boolean => {
  const open = key !== null;
  const [seen, setSeen] = useState({ open, first: key, moved: false });
  if (open !== seen.open) {
    setSeen({ open, first: key, moved: false });
  } else if (open && !seen.moved && key !== seen.first) {
    setSeen({ ...seen, moved: true });
  }
  return open && !seen.moved && key === seen.first;
};
