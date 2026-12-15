import { useCallback } from 'react';
import { useAuth } from '@/context/useAuth';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import {
  storeMiniAppHtml,
  type MiniAppHtmlSource,
} from '@/utils/miniAppHtmlFile';

/** The one save step for Mini App HTML: big apps go to the teacher's Drive when the preview flag is on. */
export function useMiniAppHtmlStore() {
  const { canAccessFeature } = useAuth();
  const { driveService } = useGoogleDrive();
  const largeFilesOn = canAccessFeature('mini-app-large-files');
  return useCallback(
    <T extends MiniAppHtmlSource & { title: string }>(app: T): Promise<T> =>
      storeMiniAppHtml(app, { largeFilesOn, drive: driveService }),
    [largeFilesOn, driveService]
  );
}
