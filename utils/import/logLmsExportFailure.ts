import { httpsCallable } from 'firebase/functions';
import { functions, isAuthBypass } from '@/config/firebase';
import { logError } from '@/utils/logError';
import { CartridgeReadError } from '@/utils/quizDocumentImport/cartridgeReader';

export function logLmsExportFailure(error: unknown): void {
  if (isAuthBypass || !(error instanceof CartridgeReadError)) return;
  const { reason } = error;
  void (async () => {
    await httpsCallable(functions, 'logLmsExportFailureV1')({ reason });
  })().catch((err: unknown) => logError('logLmsExportFailure', err));
}

export function reportingLmsExportFailure<T>(read: Promise<T>): Promise<T> {
  return read.catch((error: unknown) => {
    logLmsExportFailure(error);
    throw error;
  });
}
