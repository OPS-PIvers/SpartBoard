import { fetchDriveAudioBlobUrl } from '@/utils/soundboardAudioUrl';

export type TakeUrlResolver = (driveFileId: string) => Promise<string>;

export interface DriveTakeResolverDeps {
  getToken: () => string | null;
  refreshToken: (silent?: boolean) => Promise<string | null>;
  fetchBlobUrl?: (fileId: string, accessToken: string) => Promise<string>;
}

const AUTH_FAILURE = /\(40[13]\)/;

export function createDriveTakeUrlResolver(
  deps: DriveTakeResolverDeps
): TakeUrlResolver {
  const fetchBlobUrl = deps.fetchBlobUrl ?? fetchDriveAudioBlobUrl;
  return async (driveFileId: string) => {
    if (!driveFileId) throw new Error('missing-drive-file');
    const token = deps.getToken();
    if (!token) {
      const refreshed = await deps.refreshToken(true);
      if (!refreshed) throw new Error('no-google-token');
      return fetchBlobUrl(driveFileId, refreshed);
    }
    try {
      return await fetchBlobUrl(driveFileId, token);
    } catch (err) {
      if (!AUTH_FAILURE.test(err instanceof Error ? err.message : ''))
        throw err;
      const refreshed = await deps.refreshToken(true);
      if (!refreshed) throw err;
      return fetchBlobUrl(driveFileId, refreshed);
    }
  };
}
