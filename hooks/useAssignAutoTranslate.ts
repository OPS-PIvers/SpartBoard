import { useCallback, useLayoutEffect, useRef } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import { useAuth } from '@/context/useAuth';
import { db } from '@/config/firebase';
import { useQuizAutoTranslate } from '@/hooks/useQuizAutoTranslate';
import { isDistrictLinkedCopy } from '@/utils/districtLibraryOrigin';
import { pickupTranslationIndex } from '@/utils/plcPickupTranslations';

type AutoTranslate = ReturnType<
  typeof useQuizAutoTranslate
>['autoTranslateTargetedLocales'];
type PickupArgs = Parameters<typeof pickupTranslationIndex>[0];

export const useAssignAutoTranslate = (
  addToast: DashboardContextValue['addToast']
) => {
  const { user, googleAccessToken, refreshGoogleToken, canAccessFeature } =
    useAuth();
  const latest = useQuizAutoTranslate({
    user,
    googleAccessToken,
    refreshGoogleToken,
    canAccessFeature,
    isDistrictCopy: isDistrictLinkedCopy,
    addToast,
  });
  const uid = user?.uid;
  const latestRef = useRef({ ...latest, uid });
  useLayoutEffect(() => {
    latestRef.current = { ...latest, uid };
  });
  const autoTranslateTargetedLocales = useCallback<AutoTranslate>(
    (...args) => latestRef.current.autoTranslateTargetedLocales(...args),
    []
  );
  const pickupTranslations = useCallback((args: PickupArgs) => {
    const current = latestRef.current;
    const drive = current.translationLoader();
    return pickupTranslationIndex(args, {
      saveTranslation: drive
        ? (locale, payload) =>
            drive.saveTranslation(
              args.meta.id,
              args.data.title,
              locale,
              payload
            )
        : null,
      writeIndex: async (index) => {
        if (current.uid)
          await updateDoc(
            doc(db, 'users', current.uid, 'quizzes', args.meta.id),
            {
              translations: index,
            }
          );
      },
      autoTranslate: current.autoTranslateTargetedLocales,
      warnMissing: (index) =>
        current.warnLocalesMissingFromGroup(
          args.data,
          args.overridesByKey,
          index
        ),
    });
  }, []);
  return { autoTranslateTargetedLocales, pickupTranslations };
};
