import { useEffect, useRef, useState } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { logError } from '@/utils/logError';
import { viewAsBlocksWrite } from '@/utils/viewAsTab';
import { viewAsDirectSave } from '@/utils/viewAsAudit';
import {
  loadResultsPrintChoice,
  parseResultsPrintChoice,
  saveResultsPrintChoice,
  type ResultsPrintPresetId,
  type SavedResultsPrintChoice,
} from '@/utils/quizResultsPrintPresets';

export const RESULTS_PRINT_PROFILE_FIELD = 'resultsPrintChoice';

export function useResultsPrintChoice(
  uid: string | null,
  defaultPreset: ResultsPrintPresetId | undefined,
  adjust: (choice: SavedResultsPrintChoice) => SavedResultsPrintChoice
): [SavedResultsPrintChoice, (next: SavedResultsPrintChoice) => void] {
  const [choice, setChoice] = useState(() =>
    adjust(loadResultsPrintChoice(defaultPreset))
  );
  const touched = useRef(false);

  useEffect(() => {
    if (!uid || isAuthBypass) return undefined;
    let cancelled = false;
    Promise.resolve()
      .then(() => getDoc(doc(db, 'users', uid, 'userProfile', 'profile')))
      .then((snap) => {
        const raw: unknown = snap.data()?.[RESULTS_PRINT_PROFILE_FIELD];
        if (cancelled || !raw || touched.current) return;
        const saved = parseResultsPrintChoice(raw, defaultPreset);
        if (!viewAsBlocksWrite()) saveResultsPrintChoice(saved);
        setChoice(adjust(saved));
      })
      .catch((err: unknown) => logError('useResultsPrintChoice.load', err));
    return () => {
      cancelled = true;
    };
    // `adjust` and the default are read once per open, like the first paint.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid]);

  const update = (next: SavedResultsPrintChoice) => {
    touched.current = true;
    setChoice(next);
    saveResultsPrintChoice(next);
    if (!uid || isAuthBypass || viewAsBlocksWrite()) return;
    void Promise.resolve()
      .then(() => {
        const ref = doc(db, 'users', uid, 'userProfile', 'profile');
        return viewAsDirectSave(ref, [RESULTS_PRINT_PROFILE_FIELD], () =>
          setDoc(
            ref,
            { [RESULTS_PRINT_PROFILE_FIELD]: next },
            { mergeFields: [RESULTS_PRINT_PROFILE_FIELD] }
          )
        );
      })
      .catch((err: unknown) => logError('useResultsPrintChoice.save', err));
  };

  return [choice, update];
}
