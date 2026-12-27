import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import {
  PREVIOUS_QUIZ_LIBRARY_SETTINGS_DOC,
  normalizePreviousQuizLibrarySettings,
} from '@/config/previousQuizLibrary';
import {
  readPreviousQuizLibrary,
  rememberPreviousQuizLibrary,
} from '@/utils/previousQuizLibraryMemory';

export function usePreviousQuizLibrary(): boolean | null {
  const { user } = useAuth();
  const signedIn = !!user?.uid;
  const [previous, setPrevious] = useState<boolean | null>(() => {
    const remembered = readPreviousQuizLibrary();
    return remembered === 'check' ? null : remembered === 'on';
  });

  useEffect(() => {
    if (!signedIn) return;
    const settle = (enabled: boolean) =>
      setPrevious((current) => current ?? enabled);
    return onSnapshot(
      doc(db, 'admin_settings', PREVIOUS_QUIZ_LIBRARY_SETTINGS_DOC),
      (snap) => {
        const { enabled } = normalizePreviousQuizLibrarySettings(snap.data());
        rememberPreviousQuizLibrary(enabled ? 'on' : 'off');
        settle(enabled);
      },
      () => settle(false)
    );
  }, [signedIn]);

  return previous;
}
