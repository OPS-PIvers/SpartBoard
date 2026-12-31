import { isGlobalAdminDoc, type AdminDocProvenance } from '@/utils/superAdmin';
import { sessionDistrictStamp } from '@/utils/sessionDistrict';

export function listenInDistrict(
  adminDoc: AdminDocProvenance | null,
  listen: (orgId?: string) => () => void
): () => void {
  if (isGlobalAdminDoc(adminDoc)) return listen();
  let stopped = false;
  let stop: (() => void) | null = null;
  void sessionDistrictStamp().then(({ orgId }) => {
    if (!stopped) stop = listen(orgId);
  });
  return () => {
    stopped = true;
    stop?.();
  };
}
