import type { Dashboard } from '@/types';

export interface DrawingSource {
  ownerUid: string | null;
  ownerDashboardId: string | null;
  collaborates: boolean;
}

const OWN_SOURCE: DrawingSource = {
  ownerUid: null,
  ownerDashboardId: null,
  collaborates: false,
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
  collaboratorsShareCanvas: boolean
): DrawingSource => {
  const collaborates =
    collaboratorsShareCanvas && dashboard?.linkedShareRole === 'collaborator';
  if (
    !dashboard ||
    (dashboard.linkedShareRole !== 'viewer' && !collaborates) ||
    dashboard.linkedShareEnded ||
    !dashboard.linkedShareHostUid ||
    !dashboard.linkedShareHostDashboardId
  ) {
    return OWN_SOURCE;
  }
  return {
    ownerUid: dashboard.linkedShareHostUid,
    ownerDashboardId: dashboard.linkedShareHostDashboardId,
    collaborates,
  };
};
