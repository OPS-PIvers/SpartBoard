import { useCallback } from 'react';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import {
  storeMiniAppHtml,
  type MiniAppHtmlSource,
} from '@/utils/miniAppHtmlFile';

export function useMiniAppHtmlStore() {
  const { driveService } = useGoogleDrive();
  return useCallback(
    <T extends MiniAppHtmlSource & { title: string }>(app: T): Promise<T> =>
      storeMiniAppHtml(app, { drive: driveService }),
    [driveService]
  );
}
