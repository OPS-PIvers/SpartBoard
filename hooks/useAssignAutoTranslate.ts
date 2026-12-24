import type { DashboardContextValue } from '@/context/DashboardContextValue';
import { useAuth } from '@/context/useAuth';
import { useQuizAutoTranslate } from '@/hooks/useQuizAutoTranslate';
import { isDistrictLinkedCopy } from '@/utils/districtLibraryOrigin';

export const useAssignAutoTranslate = (
  addToast: DashboardContextValue['addToast']
) => {
  const { user, googleAccessToken, refreshGoogleToken, canAccessFeature } =
    useAuth();
  return useQuizAutoTranslate({
    user,
    googleAccessToken,
    refreshGoogleToken,
    canAccessFeature,
    isDistrictCopy: isDistrictLinkedCopy,
    addToast,
  }).autoTranslateTargetedLocales;
};
