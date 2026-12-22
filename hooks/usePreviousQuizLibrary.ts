import { useEffect, useState } from 'react';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import {
  PREVIOUS_QUIZ_LIBRARY_SETTINGS_DOC,
  normalizePreviousQuizLibrarySettings,
} from '@/config/previousQuizLibrary';

export function usePreviousQuizLibrary(): boolean {
  const { user } = useAuth();
  const signedIn = !!user?.uid;
  const [enabled, setEnabled] = useState(false);

  useEffect(() => {
    if (!signedIn) return;
    return onSnapshot(
      doc(db, 'admin_settings', PREVIOUS_QUIZ_LIBRARY_SETTINGS_DOC),
      (snap) =>
        setEnabled(
          snap.exists() &&
            normalizePreviousQuizLibrarySettings(snap.data()).enabled
        ),
      () => setEnabled(false)
    );
  }, [signedIn]);

  return signedIn && enabled;
}
