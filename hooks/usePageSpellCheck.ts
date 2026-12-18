import { useEffect } from 'react';

export const usePageSpellCheck = (off: boolean): void => {
  useEffect(() => {
    if (!off) return;
    const root = document.documentElement;
    root.setAttribute('spellcheck', 'false');
    return () => root.removeAttribute('spellcheck');
  }, [off]);
};
