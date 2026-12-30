// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const call = vi.fn((_data: unknown) => Promise.resolve({ data: {} }));
vi.mock('firebase/functions', () => ({ httpsCallable: () => call }));
vi.mock('@/config/firebase', () => ({
  functions: {},
  auth: { currentUser: { uid: 't1' } },
  isAuthBypass: false,
}));

import {
  countAppError,
  countEmptyHelpSearch,
  flushAppSignalsForTest,
  installAppSignals,
} from './appSignals';
import { logError } from './logError';

const rows = () =>
  (call.mock.calls[0]?.[0] as { rows: Record<string, unknown>[] }).rows;

describe('app signals', () => {
  beforeEach(async () => {
    await flushAppSignalsForTest();
    call.mockClear();
  });

  it('counts repeats of one error as one row and leaves the message out', async () => {
    const err = Object.assign(new Error('no access to users/abc'), {
      code: 'permission-denied',
    });
    countAppError('saveBoard', err);
    countAppError('saveBoard', err);
    await flushAppSignalsForTest();
    expect(rows()).toEqual([
      {
        kind: 'error',
        scope: 'saveBoard',
        code: 'permission-denied',
        page: '/',
        count: 2,
      },
    ]);
  });

  it('ignores a page chunk that failed to load and cancelled requests', async () => {
    countAppError(
      'x',
      new Error('Failed to fetch dynamically imported module: /a.js')
    );
    countAppError('x', new DOMException('stopped', 'AbortError'));
    await flushAppSignalsForTest();
    expect(call).not.toHaveBeenCalled();
  });

  it('counts errors sent through logError once installed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    installAppSignals();
    logError('rosterLoad', new TypeError('bad'));
    await flushAppSignalsForTest();
    expect(rows()[0]).toMatchObject({ scope: 'rosterLoad', code: 'TypeError' });
  });

  it('names an uncaught error by its shape and never by its text', async () => {
    installAppSignals();
    window.dispatchEvent(
      new ErrorEvent('error', {
        error: new TypeError(
          "Cannot read properties of undefined (reading 'Jane Doe')"
        ),
      })
    );
    await flushAppSignalsForTest();
    expect(rows()[0]).toMatchObject({ scope: 'Uncaught.read-missing-value' });
    expect(JSON.stringify(rows())).not.toContain('Jane');
  });

  it('counts a help search once', async () => {
    countEmptyHelpSearch('  Bell Schedule ');
    countEmptyHelpSearch('bell schedule');
    countEmptyHelpSearch('ab');
    await flushAppSignalsForTest();
    expect(rows()).toEqual([{ kind: 'help-search', query: 'bell schedule' }]);
  });
});
