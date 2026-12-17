import { useState } from 'react';

const BANK_HIDDEN_KEY = 'spartboard.commentBankListHidden';

/** Whether the highlight popover's Comment bank list is hidden, remembered in this browser. */
export const useBankListHidden = (): [boolean, (hidden: boolean) => void] => {
  const [hidden, setHidden] = useState(() => {
    try {
      return window.localStorage.getItem(BANK_HIDDEN_KEY) === '1';
    } catch {
      return false;
    }
  });
  const set = (next: boolean) => {
    setHidden(next);
    try {
      window.localStorage.setItem(BANK_HIDDEN_KEY, next ? '1' : '0');
    } catch {
      // Private mode: the choice lasts this page only.
    }
  };
  return [hidden, set];
};
