import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepCallablesWarm } from './warmCallables';

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue({ status: 204 });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('GCLOUD_PROJECT', 'spartboard-dev');
  vi.stubEnv('FUNCTIONS_EMULATOR', '');
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('keepCallablesWarm', () => {
  it("pings the class names function in this project without a caller's data", async () => {
    await keepCallablesWarm();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://us-central1-spartboard-dev.cloudfunctions.net/getPseudonymsForAssignmentV1',
      { method: 'OPTIONS', signal: expect.any(AbortSignal) as AbortSignal }
    );
  });

  it('never fails the job it runs in', async () => {
    fetchMock.mockRejectedValue(new Error('timed out'));
    await expect(keepCallablesWarm()).resolves.toBeUndefined();
  });

  it('stays quiet in the emulator', async () => {
    vi.stubEnv('FUNCTIONS_EMULATOR', 'true');
    await keepCallablesWarm();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
