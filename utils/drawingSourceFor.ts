import type { Dashboard } from '@/types';

export interface DrawingSource {
  ownerUid: string | null;
  ownerDashboardId: string | null;
  collaborates: boolean;
  awaitingHost: boolean;
}

const OWN_SOURCE: DrawingSource = {
  ownerUid: null,
  ownerDashboardId: null,
  collaborates: false,
  awaitingHost: false,
};

export const drawingSourceFor = (
  dashboard:
    | Pick<
        Dashboard,
        | 'linkedShareRole'
        | 'linkedShareEnded'
        | 'linkedShareHostUid'
        | 'linkedShareHostDashboardId'
      >
    | null
    | undefined,
  collaboratorsShareCanvas: boolean | 'loading'
): DrawingSource => {
  const collaborates =
    collaboratorsShareCanvas !== false &&
    dashboard?.linkedShareRole === 'collaborator';
  if (
    !dashboard ||
    (dashboard.linkedShareRole !== 'viewer' && !collaborates) ||
    dashboard.linkedShareEnded
  ) {
    return OWN_SOURCE;
  }
  if (
    (collaborates && collaboratorsShareCanvas === 'loading') ||
    !dashboard.linkedShareHostUid ||
    !dashboard.linkedShareHostDashboardId
  ) {
    const shareHasNoHostBoard = dashboard.linkedShareHostDashboardId === null;
    return collaborates && !shareHasNoHostBoard
      ? { ...OWN_SOURCE, collaborates, awaitingHost: true }
      : OWN_SOURCE;
  }
  return {
    ownerUid: dashboard.linkedShareHostUid,
    ownerDashboardId: dashboard.linkedShareHostDashboardId,
    collaborates,
    awaitingHost: false,
  };
};
