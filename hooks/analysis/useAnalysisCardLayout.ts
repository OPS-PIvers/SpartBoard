import { useEffect, useRef, useState } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { logError } from '@/utils/logError';
import { viewAsBlocksWrite } from '@/utils/viewAsTab';
import { viewAsDirectSave } from '@/utils/viewAsAudit';
import {
  ANALYSIS_CARDS_PROFILE_FIELD,
  DEFAULT_ANALYSIS_LAYOUT,
  parseAnalysisLayout,
  type AnalysisCardLayout,
} from '@/utils/analysis/analysisCards';

// The last layout per teacher, so remounting the view (a new Class) keeps it without a flash.
let cached: { uid: string | null; layout: AnalysisCardLayout } | null = null;

/** The Analysis card layout, saved per teacher in their profile (ANALYSIS.md D14). */
export function useAnalysisCardLayout(
  uid: string | null
): [AnalysisCardLayout, (next: AnalysisCardLayout) => void] {
  const [layout, setLayoutState] = useState(() =>
    cached?.uid === uid ? cached.layout : DEFAULT_ANALYSIS_LAYOUT
  );
  const setLayout = (next: AnalysisCardLayout) => {
    cached = { uid, layout: next };
    setLayoutState(next);
  };
  // Set by the teacher's first change; the saved copy never replaces it.
  const touched = useRef(false);

  useEffect(() => {
    if (!uid || isAuthBypass) return undefined;
    let cancelled = false;
    Promise.resolve()
      .then(() => getDoc(doc(db, 'users', uid, 'userProfile', 'profile')))
      .then((snap) => {
        const raw: unknown = snap.data()?.[ANALYSIS_CARDS_PROFILE_FIELD];
        if (cancelled || !raw || touched.current) return;
        const next = parseAnalysisLayout(raw);
        cached = { uid, layout: next };
        setLayoutState(next);
      })
      .catch((err: unknown) => logError('useAnalysisCardLayout.load', err));
    return () => {
      cancelled = true;
    };
  }, [uid]);

  const update = (next: AnalysisCardLayout) => {
    touched.current = true;
    setLayout(next);
    if (!uid || isAuthBypass || viewAsBlocksWrite()) return;
    void Promise.resolve()
      .then(() => {
        const ref = doc(db, 'users', uid, 'userProfile', 'profile');
        return viewAsDirectSave(ref, [ANALYSIS_CARDS_PROFILE_FIELD], () =>
          setDoc(
            ref,
            { [ANALYSIS_CARDS_PROFILE_FIELD]: next },
            { mergeFields: [ANALYSIS_CARDS_PROFILE_FIELD] }
          )
        );
      })
      .catch((err: unknown) => logError('useAnalysisCardLayout.save', err));
  };

  return [layout, update];
}
