import { useContext, useMemo } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import { AuthContext } from '@/context/AuthContextValue';
import { logError } from '@/utils/logError';
import { createDriveTakeUrlResolver } from '@/utils/quizMediaPlayback';
import {
  createKeptPageLoader,
  driveBlobReader,
  type KeptPageLoader,
} from '@/utils/paperPageFetch';
import {
  PAPER_PAGE_CALLABLE,
  type GetPaperPageRequest,
  type GetPaperPageResponse,
} from '@/utils/paperWritten';

const noRefresh = (): Promise<string | null> => Promise.resolve(null);

/** The teacher's kept-page loader: Drive once archived, else the session callable; `given` wins (tests, harnesses). */
export function useKeptPageLoader(
  given: KeptPageLoader | undefined,
  logTag: string
): KeptPageLoader {
  const auth = useContext(AuthContext);
  const googleAccessToken = auth?.googleAccessToken;
  const refreshGoogleToken = auth?.refreshGoogleToken ?? noRefresh;
  return useMemo<KeptPageLoader>(
    () =>
      given ??
      createKeptPageLoader({
        fetchDriveBlob: driveBlobReader(
          createDriveTakeUrlResolver({
            getToken: () => googleAccessToken ?? null,
            refreshToken: refreshGoogleToken,
          })
        ),
        callPage: async (req) =>
          (
            await httpsCallable<GetPaperPageRequest, GetPaperPageResponse>(
              functions,
              PAPER_PAGE_CALLABLE
            )(req)
          ).data,
        onFailure: (_ref, err) => logError(logTag, err),
      }),
    [given, googleAccessToken, refreshGoogleToken, logTag]
  );
}
