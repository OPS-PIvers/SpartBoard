import { beforeEach, describe, expect, it, vi } from 'vitest';

const call = vi.fn<(data: unknown) => Promise<unknown>>();

vi.mock('firebase/functions', () => ({
  httpsCallable: (_functions: unknown, name: string) => (data: unknown) =>
    call({ name, data }),
}));
vi.mock('@/config/firebase', () => ({ functions: {}, isAuthBypass: false }));

import { CartridgeReadError } from '@/utils/quizDocumentImport/cartridgeReader';
import { reportingLmsExportFailure } from './logLmsExportFailure';

beforeEach(() => call.mockReset().mockResolvedValue({}));

describe('reportingLmsExportFailure', () => {
  it('logs only the reason and keeps the error for the teacher', async () => {
    const error = new CartridgeReadError(
      'secret-file.zip says no',
      'no-questions'
    );
    await expect(reportingLmsExportFailure(Promise.reject(error))).rejects.toBe(
      error
    );
    expect(call.mock.calls).toEqual([
      [{ name: 'logLmsExportFailureV1', data: { reason: 'no-questions' } }],
    ]);
  });

  it('logs nothing for other errors or a good read', async () => {
    await expect(
      reportingLmsExportFailure(Promise.reject(new Error('too large')))
    ).rejects.toThrow('too large');
    await expect(reportingLmsExportFailure(Promise.resolve(1))).resolves.toBe(
      1
    );
    expect(call).not.toHaveBeenCalled();
  });
});
