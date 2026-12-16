import { useState } from 'react';

const OPEN_KEY = 'spart.assignedSettingsOpen.v1';
const readOpen = (): boolean => {
  try {
    return localStorage.getItem(OPEN_KEY) !== 'closed';
  } catch {
    return true;
  }
};
const writeOpen = (open: boolean) => {
  try {
    localStorage.setItem(OPEN_KEY, open ? 'open' : 'closed');
  } catch {
    // Remembering the card is a convenience only.
  }
};

/** Whether the settings list is open, remembered across assignments. */
export function useAssignmentSettingsOpen(): [boolean, () => void] {
  const [open, setOpen] = useState(readOpen);
  return [
    open,
    () => {
      setOpen(!open);
      writeOpen(!open);
    },
  ];
}
