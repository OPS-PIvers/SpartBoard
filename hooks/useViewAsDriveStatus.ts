import { useSyncExternalStore } from 'react';
import { isViewAsTab } from '@/utils/viewAsTab';
import {
  getViewAsDriveStatus,
  subscribeViewAsDrive,
  type ViewAsDriveStatus,
} from '@/utils/viewAsDrive';

export function useViewAsDriveStatus(): ViewAsDriveStatus | null {
  const status = useSyncExternalStore(
    subscribeViewAsDrive,
    getViewAsDriveStatus,
    getViewAsDriveStatus
  );
  return isViewAsTab ? status : null;
}
