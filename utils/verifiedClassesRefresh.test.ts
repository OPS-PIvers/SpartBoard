import { describe, it, expect, vi, beforeEach } from 'vitest';

const call = vi.fn();
vi.mock('firebase/functions', () => ({
  httpsCallable: () => call,
}));
vi.mock('@/config/firebase', () => ({ functions: {} }));

import {
  CLASS_NOT_TAUGHT_MESSAGE,
  openClassLinkImport,
  refreshVerifiedClassesIfStale,
  withVerifiedClassesRetry,
} from './verifiedClassesRefresh';

const T = 1_800_000_000_000;

describe('refreshVerifiedClassesIfStale', () => {
  beforeEach(() => {
    call.mockReset();
    localStorage.clear();
  });

  it('refreshes once, then waits about a day', async () => {
    call.mockResolvedValue({ data: { count: 2, classlinkAt: 1 } });
    await refreshVerifiedClassesIfStale('u', T);
    await refreshVerifiedClassesIfStale('u', T + 1);
    expect(call).toHaveBeenCalledTimes(1);
    await refreshVerifiedClassesIfStale('u', T + 21 * 60 * 60 * 1000);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it('retries in about an hour when ClassLink has not answered, and next load after a failure', async () => {
    call.mockResolvedValueOnce({ data: { count: 0, classlinkAt: null } });
    await refreshVerifiedClassesIfStale('u', T);
    await refreshVerifiedClassesIfStale('u', T + 1);
    expect(call).toHaveBeenCalledTimes(1);
    call.mockRejectedValueOnce(new Error('offline'));
    await refreshVerifiedClassesIfStale('u', T + 61 * 60 * 1000);
    call.mockResolvedValueOnce({ data: { count: 1, classlinkAt: 5 } });
    await refreshVerifiedClassesIfStale('u', T + 62 * 60 * 1000);
    await refreshVerifiedClassesIfStale('u', T + 63 * 60 * 1000);
    expect(call).toHaveBeenCalledTimes(3);
  });
});

describe('refreshVerifiedClassesIfStale in-flight entry', () => {
  it('is cleared when the call throws at once', async () => {
    call.mockReset();
    localStorage.clear();
    call.mockImplementationOnce(() => {
      throw new Error('no app');
    });
    call.mockResolvedValue({ data: { count: 1, classlinkAt: 1 } });
    await refreshVerifiedClassesIfStale('thrown', T);
    await refreshVerifiedClassesIfStale('thrown', T + 1);
    expect(call).toHaveBeenCalledTimes(2);
  });
});

describe('withVerifiedClassesRetry', () => {
  const denied = Object.assign(new Error('denied'), {
    code: 'permission-denied',
  });

  beforeEach(() => {
    call.mockReset();
    localStorage.clear();
  });

  it('refreshes the list once and retries a refused class-targeted write', async () => {
    call.mockResolvedValue({ data: { count: 2, classlinkAt: 1 } });
    await refreshVerifiedClassesIfStale('u', T);
    const write = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(denied)
      .mockResolvedValueOnce('ok');
    await expect(
      withVerifiedClassesRetry('u', true, write, T + 1)
    ).resolves.toBe('ok');
    expect(write).toHaveBeenCalledTimes(2);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it('waits for a refresh already under way before retrying', async () => {
    let answer: (v: unknown) => void = () => undefined;
    call.mockReturnValue(new Promise((r) => (answer = r)));
    const running = refreshVerifiedClassesIfStale('busy', T);
    let listed = false;
    const write = vi.fn(() =>
      listed ? Promise.resolve('ok') : Promise.reject(denied)
    );
    const result = withVerifiedClassesRetry('busy', true, write, T + 1);
    await new Promise((r) => setTimeout(r, 0));
    listed = true;
    answer({ data: { count: 2, classlinkAt: 1 } });
    await expect(result).resolves.toBe('ok');
    await running;
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('explains a second refusal', async () => {
    call.mockResolvedValue({ data: { count: 0, classlinkAt: 1 } });
    const write = vi.fn<() => Promise<void>>().mockRejectedValue(denied);
    await expect(withVerifiedClassesRetry('u', true, write, T)).rejects.toThrow(
      CLASS_NOT_TAUGHT_MESSAGE
    );
  });

  it('passes other failures and untargeted writes straight through', async () => {
    const offline = Object.assign(new Error('offline'), {
      code: 'unavailable',
    });
    await expect(
      withVerifiedClassesRetry('u', true, () => Promise.reject(offline), T)
    ).rejects.toBe(offline);
    await expect(
      withVerifiedClassesRetry('u', false, () => Promise.reject(denied), T)
    ).rejects.toBe(denied);
    expect(call).not.toHaveBeenCalled();
  });
});

describe('openClassLinkImport', () => {
  it('opens My Classes with the ClassLink importer', () => {
    const seen = vi.fn();
    const listener = (e: Event) => {
      seen((e as CustomEvent<unknown>).detail);
    };
    window.addEventListener('open-sidebar', listener);
    openClassLinkImport();
    window.removeEventListener('open-sidebar', listener);
    expect(seen).toHaveBeenCalledWith({
      section: 'classes',
      classLinkImport: true,
    });
  });
});
