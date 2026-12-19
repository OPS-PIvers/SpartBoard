import type { ExtensionUpdateStatus } from '@/components/tours/web/extensionProtocol';

export interface UpdateCheckDeps {
  requestUpdateCheck: () => Promise<{ status: string }>;
  reload: () => void;
  later: (fn: () => void) => void;
}

export function createUpdateCheck(deps: UpdateCheckDeps) {
  return async (): Promise<ExtensionUpdateStatus> => {
    let status: string;
    try {
      ({ status } = await deps.requestUpdateCheck());
    } catch {
      return 'throttled';
    }
    if (status === 'update_available') {
      deps.later(deps.reload);
      return 'available';
    }
    return status === 'no_update' ? 'none' : 'throttled';
  };
}
