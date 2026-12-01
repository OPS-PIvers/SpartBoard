import { useCallback, useEffect, useState } from 'react';
import { pingExtension } from '@/components/tours/web/extensionClient';
import {
  checkSchoolProfile,
  type SchoolProfileState,
} from '@/utils/schoolProfile';

export type SchoolProfileGate = 'off' | 'checking' | SchoolProfileState;

/** Checks the Chrome profile on load and each time the student comes back to the page. */
export function useSchoolProfileGate(required: boolean): {
  gate: SchoolProfileGate;
  /** True once the page had passed, so a later failure reads as a return. */
  passedBefore: boolean;
  recheck: () => void;
} {
  const [state, setState] = useState<SchoolProfileState | null>(null);
  const [passedBefore, setPassedBefore] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!required) return;
    let live = true;
    let latest = 0;
    const check = () => {
      const run = (latest += 1);
      void checkSchoolProfile(pingExtension).then((next) => {
        if (!live || run !== latest) return;
        setState(next);
        if (next === 'ok') setPassedBefore(true);
      });
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    check();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', check);
    };
  }, [required, nonce]);

  const recheck = useCallback(() => setNonce((n) => n + 1), []);
  return {
    gate: required ? (state ?? 'checking') : 'off',
    passedBefore,
    recheck,
  };
}
