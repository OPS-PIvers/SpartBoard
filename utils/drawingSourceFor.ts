import type { Dashboard } from '@/types';

export interface DrawingSource {
  ownerUid: string | null;
  ownerDashboardId: string | null;
}

const OWN_SOURCE: DrawingSource = { ownerUid: null, ownerDashboardId: null };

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
    | undefined
): DrawingSource => {
  if (
    dashboard?.linkedShareRole !== 'viewer' ||
    dashboard.linkedShareEnded ||
    !dashboard.linkedShareHostUid ||
    !dashboard.linkedShareHostDashboardId
  ) {
    return OWN_SOURCE;
  }
  return {
    ownerUid: dashboard.linkedShareHostUid,
    ownerDashboardId: dashboard.linkedShareHostDashboardId,
  };
};
