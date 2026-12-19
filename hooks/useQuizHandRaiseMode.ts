import { useContext, useMemo } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import {
  DEFAULT_QUIZ_HAND_RAISE_MODE,
  readQuizHandRaiseMode,
  readQuizLiveViewAlwaysNotify,
  resolveGateBuildingIds,
  type QuizHandRaiseMode,
} from '@/utils/quizHandRaise';

export function useQuizHandRaiseMode(): QuizHandRaiseMode {
  const auth = useContext(AuthContext);
  const permissions = auth?.featurePermissions;
  const membershipBuildingIds = auth?.buildingIds;
  const selectedBuildings = auth?.selectedBuildings;
  return useMemo(() => {
    if (!permissions) return DEFAULT_QUIZ_HAND_RAISE_MODE;
    return readQuizHandRaiseMode(
      permissions,
      resolveGateBuildingIds(membershipBuildingIds, selectedBuildings)
    );
  }, [permissions, membershipBuildingIds, selectedBuildings]);
}

export function useQuizLiveViewAlwaysNotify(): boolean {
  const auth = useContext(AuthContext);
  const permissions = auth?.featurePermissions;
  const membershipBuildingIds = auth?.buildingIds;
  const selectedBuildings = auth?.selectedBuildings;
  return useMemo(
    () =>
      readQuizLiveViewAlwaysNotify(
        permissions,
        resolveGateBuildingIds(membershipBuildingIds, selectedBuildings)
      ),
    [permissions, membershipBuildingIds, selectedBuildings]
  );
}
