/* eslint-disable @typescript-eslint/no-unsafe-assignment */
/**
 * Regression test for the NextUp auto-expiry day-rollover check.
 *
 * Bug: the widget's auto-expiry `useEffect` only re-ran when
 * `config.isActive`/`config.createdAt` changed identity — there was no
 * time-based re-trigger. A session left active on an idle classroom display
 * overnight (no student joining the queue, no other config write) stayed
 * "active" indefinitely past midnight instead of auto-expiring at the next
 * calendar day, because nothing ever caused the effect to re-run and
 * re-evaluate `new Date()` against the stored `createdAt`. Same root cause
 * as CountdownWidget (#1774) and CalendarWidget (#1955): a date comparison
 * with no ticking dependency.
 *
 * Fix: added a `nowTick` state that ticks every 60s via `setInterval` and is
 * included in the auto-expiry effect's dependency array, so the day
 * comparison (extracted to the pure, independently-tested
 * `shouldExpireNextUpQueue` in nextUpQueueUtils.ts) re-runs periodically
 * regardless of whether `config` changed.
 */
import '@testing-library/jest-dom';
import React from 'react';
import { act, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextUpWidget } from './Widget';
import { SubShareContentContext } from '@/context/SubShareContentContextValue';
import { noSubShareKey } from '@/tests/testHelpers/subShareContent';
import { NextUpConfig, WidgetData } from '@/types';
import { subShareContextValue } from '@/tests/helpers/subShareContext';

const mockUpdateWidget = vi.fn();
const mockUpdateDoc = vi.fn((..._args: unknown[]) => Promise.resolve());
// The file the owner's session record binds to every widget here; 'queue-file' unless a test says otherwise.
let sessionFile = 'queue-file';
// The board the owner's session record binds the widget to.
let sessionBoard = 'board-1';

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    updateWidget: mockUpdateWidget,
    activeDashboard: { id: 'board-1', widgets: [] },
  }),
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { uid: 'teacher-1' } }),
}));

const downloadFile = vi.fn();
const updateFileContent = vi.fn((..._args: unknown[]) => Promise.resolve());
const isInAppFolder = vi.fn((fileId: string) =>
  Promise.resolve(fileId !== 'foreign-file-1')
);
const driveService = { downloadFile, updateFileContent, isInAppFolder };
vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({ driveService }),
}));
type SnapshotListener = (snap: unknown) => void;
let entriesListener: SnapshotListener | null = null;
const mockDeleteDoc = vi.fn((..._args: unknown[]) => Promise.resolve());
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn() }),
}));
vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
vi.mock('firebase/firestore', () => ({
  collection: () => ({}),
  query: () => ({}),
  orderBy: () => ({}),
  limit: () => ({}),
  deleteDoc: (...args: unknown[]) => mockDeleteDoc(...args),
  doc: (_db: unknown, ...path: string[]) => ({ path: path.join('/') }),
  getDoc: () =>
    Promise.resolve({
      exists: () => true,
      data: () => ({ activeDriveFileId: sessionFile, boardId: sessionBoard }),
    }),
  updateDoc: (...args: unknown[]) => mockUpdateDoc(...args),
  deleteField: () => 'deleteField',
  getDocsFromServer: () => Promise.resolve({ docs: [] }),
  // No session doc in these tests, so every claim falls back to draining as before.
  runTransaction: (
    _db: unknown,
    run: (tx: { get: () => Promise<unknown> }) => Promise<unknown>
  ) => run({ get: () => Promise.resolve({ exists: () => false }) }),
  onSnapshot: (_q: unknown, listener: SnapshotListener) => {
    entriesListener = listener;
    return () => undefined;
  },
}));

const buildWidget = (config: Partial<NextUpConfig>): WidgetData => ({
  id: 'nextup-widget',
  type: 'nextUp',
  x: 0,
  y: 0,
  w: 350,
  h: 500,
  z: 1,
  flipped: false,
  config: {
    activeDriveFileId: null,
    sessionName: 'Help Queue',
    isActive: false,
    createdAt: 0,
    lastUpdated: 0,
    displayCount: 3,
    styling: {
      fontFamily: 'lexend',
      themeColor: '#2d3f89',
      animation: 'slide',
    },
    ...config,
  } satisfies NextUpConfig,
});

describe('NextUpWidget auto-expiry', () => {
  beforeEach(() => {
    sessionFile = 'queue-file';
    mockUpdateWidget.mockClear();
    mockUpdateDoc.mockClear();
    vi.useFakeTimers();
    // A few minutes before local midnight.
    vi.setSystemTime(new Date('2026-07-23T23:58:00'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not expire an active session created earlier the same day', () => {
    render(
      <NextUpWidget
        widget={buildWidget({
          isActive: true,
          createdAt: new Date('2026-07-23T08:00:00').getTime(),
        })}
      />
    );

    expect(mockUpdateWidget).not.toHaveBeenCalled();
    expect(mockUpdateDoc).not.toHaveBeenCalled();
  });

  it('auto-expires an idle overnight session once the clock ticks past midnight', async () => {
    render(
      <NextUpWidget
        widget={buildWidget({
          isActive: true,
          // Created a few minutes before the fake "now" above — matches
          // today, so no expiry on mount.
          createdAt: new Date('2026-07-23T23:50:00').getTime(),
        })}
      />
    );

    // No config write yet — the session was created today.
    expect(mockUpdateWidget).not.toHaveBeenCalled();

    // Advance past midnight with NO other state change (mirrors an idle
    // classroom display: no student joins the queue overnight).
    act(() => {
      vi.advanceTimersByTime(5 * 60 * 1000); // +5 minutes → 00:03 next day
    });

    // Only isActive is patched, so the rest of the config can't be overwritten with stale values.
    expect(mockUpdateWidget).toHaveBeenCalledWith('nextup-widget', {
      config: { isActive: false },
    });
    // The student join link closes with it, once the record shows the session is this board's.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mockUpdateDoc).toHaveBeenCalledWith(
      { path: 'nextup_sessions/teacher-1_nextup-widget' },
      { isActive: false }
    );
  });
});

// A sub cannot read the teacher's Drive, so the queue they see is the one the
// share carried (plan §3.4).
describe('NextUpWidget inside a sub share', () => {
  beforeEach(() => {
    mockUpdateWidget.mockClear();
    downloadFile.mockClear();
  });

  function InShare({ children }: { children: React.ReactNode }) {
    return (
      <SubShareContentContext.Provider
        value={subShareContextValue({
          shareId: 'share-1',
          version: 0,
          loadKey: noSubShareKey,
          load: () => Promise.resolve(null),
        })}
      >
        {children}
      </SubShareContentContext.Provider>
    );
  }

  const shared = buildWidget({
    isActive: true,
    activeDriveFileId: 'queue-file',
    createdAt: Date.now(),
    subShareQueue: [
      { id: 'q1', name: 'Ada', status: 'active', joinedAt: 1 },
      { id: 'q2', name: 'Bo', status: 'waiting', joinedAt: 2 },
    ],
  });

  it('shows the queue the share carried', () => {
    const { getByText } = render(
      <InShare>
        <NextUpWidget widget={shared} />
      </InShare>
    );

    expect(getByText('Ada')).toBeInTheDocument();
    expect(getByText('Bo')).toBeInTheDocument();
  });

  it('reads nothing from the teacher’s Drive and writes no config', () => {
    render(
      <InShare>
        <NextUpWidget widget={shared} />
      </InShare>
    );

    expect(downloadFile).not.toHaveBeenCalled();
    expect(mockUpdateWidget).not.toHaveBeenCalled();
  });

  // Both write to the teacher's Drive queue file, which a sub cannot touch.
  it('offers neither Next nor Reset', () => {
    const { queryByText, queryByTitle } = render(
      <InShare>
        <NextUpWidget widget={shared} />
      </InShare>
    );

    expect(queryByText('NEXT')).not.toBeInTheDocument();
    expect(queryByTitle('Reset Queue')).not.toBeInTheDocument();
  });

  it('says so when nobody was in the queue', () => {
    const { getByText } = render(
      <InShare>
        <NextUpWidget widget={buildWidget({ isActive: true })} />
      </InShare>
    );

    expect(getByText('No queue')).toBeInTheDocument();
  });

  it('still runs the teacher’s own session off the share', async () => {
    downloadFile.mockResolvedValue({ text: () => Promise.resolve('[]') });
    const { getByText } = render(
      <NextUpWidget
        widget={buildWidget({
          isActive: true,
          activeDriveFileId: 'queue-file',
          createdAt: Date.now(),
        })}
      />
    );

    expect(getByText('NEXT')).toBeInTheDocument();
    await waitFor(() =>
      expect(downloadFile).toHaveBeenCalledWith('queue-file')
    );
  });
});

describe('NextUpWidget taking in student joins', () => {
  beforeEach(() => {
    mockUpdateWidget.mockClear();
    mockDeleteDoc.mockClear();
    updateFileContent.mockClear();
    entriesListener = null;
    downloadFile.mockResolvedValue({ text: () => Promise.resolve('[]') });
  });

  const entrySnap = (...ids: string[]) => joinSnap(1, ...ids);
  const joinSnap = (joinedAt: number, ...ids: string[]) => ({
    empty: ids.length === 0,
    docs: ids.map((id) => ({
      id,
      ref: { id },
      data: () => ({ name: `Student ${id}`, joinedAt }),
    })),
  });

  it('saves the queue, then deletes the joins and patches only lastUpdated', async () => {
    const { findByText } = render(
      <NextUpWidget
        widget={{
          ...buildWidget({
            isActive: true,
            activeDriveFileId: 'queue-file',
            createdAt: Date.now(),
          }),
          id: 'nextup-joins',
        }}
      />
    );
    await act(async () => {
      await Promise.resolve();
    });

    await act(async () => {
      entriesListener?.(entrySnap('a'));
      await Promise.resolve();
    });
    // A second snapshot arrives before the first drain finishes.
    await act(async () => {
      entriesListener?.(entrySnap('a', 'b'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(await findByText('Student a')).toBeInTheDocument();
    expect(await findByText('Student b')).toBeInTheDocument();
    const lastSaved = JSON.parse(
      await (updateFileContent.mock.calls.at(-1)?.[1] as Blob).text()
    ) as { id: string }[];
    expect(lastSaved.map((item) => item.id)).toEqual(['a_1', 'b_1']);
    expect(mockDeleteDoc).toHaveBeenCalled();
    for (const [, update] of mockUpdateWidget.mock.calls) {
      expect(update).toEqual({ config: { lastUpdated: expect.any(Number) } });
    }
    expect(mockUpdateWidget).toHaveBeenCalled();
  });

  it('advances from the queue Drive holds now, not this tab’s older copy', async () => {
    const { findByText, getByText } = render(
      <NextUpWidget
        widget={{
          ...buildWidget({
            isActive: true,
            activeDriveFileId: 'queue-file',
            createdAt: Date.now(),
          }),
          id: 'nextup-advance',
        }}
      />
    );
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      entriesListener?.(entrySnap('a'));
      await Promise.resolve();
    });
    await act(async () => {
      entriesListener?.(entrySnap('a'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await findByText('Student a');
    // Another tab has since added b and c to the Drive file.
    const driveQueue = [
      { id: 'a_1', name: 'Student a', joinedAt: 1, status: 'active' },
      { id: 'b_1', name: 'Student b', joinedAt: 1, status: 'waiting' },
      { id: 'c_1', name: 'Student c', joinedAt: 1, status: 'waiting' },
    ];
    downloadFile.mockResolvedValue({
      text: () => Promise.resolve(JSON.stringify(driveQueue)),
    });
    updateFileContent.mockClear();

    await act(async () => {
      fireEvent.click(getByText('NEXT'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const saved = JSON.parse(
      await (updateFileContent.mock.calls.at(-1)?.[1] as Blob).text()
    ) as { id: string; status: string }[];
    expect(saved.map((q) => `${q.id}:${q.status}`)).toEqual([
      'a_1:done',
      'b_1:active',
      'c_1:waiting',
    ]);
  });

  const setupAdvance = async (id: string) => {
    const utils = render(
      <NextUpWidget
        widget={{
          ...buildWidget({
            isActive: true,
            activeDriveFileId: 'queue-file',
            createdAt: Date.now(),
          }),
          id,
        }}
      />
    );
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      entriesListener?.(entrySnap('a', 'b'));
      await Promise.resolve();
    });
    await act(async () => {
      entriesListener?.(entrySnap('a', 'b'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await utils.findByText('Student b');
    updateFileContent.mockClear();
    return utils;
  };

  it('still advances from its own copy when the Drive read fails', async () => {
    const { getByText } = await setupAdvance('nextup-advance-fail');
    downloadFile.mockRejectedValue(new Error('offline'));
    await act(async () => {
      fireEvent.click(getByText('NEXT'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    const saved = JSON.parse(
      await (updateFileContent.mock.calls.at(-1)?.[1] as Blob).text()
    ) as { id: string; status: string }[];
    expect(saved.map((q) => `${q.id}:${q.status}`)).toEqual([
      'a_1:done',
      'b_1:active',
    ]);
  });

  it('advances once when NEXT is clicked again during the Drive read', async () => {
    const { getByText } = await setupAdvance('nextup-advance-twice');
    let finish: (v: unknown) => void = () => undefined;
    downloadFile.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      })
    );
    await act(async () => {
      fireEvent.click(getByText('NEXT'));
      fireEvent.click(getByText('NEXT'));
      await Promise.resolve();
    });
    expect(getByText('NEXT')).toBeDisabled();
    await act(async () => {
      finish({
        text: () =>
          Promise.resolve(
            JSON.stringify([
              { id: 'a_1', name: 'Student a', joinedAt: 1, status: 'active' },
              { id: 'b_1', name: 'Student b', joinedAt: 1, status: 'waiting' },
            ])
          ),
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(updateFileContent).toHaveBeenCalledTimes(1);
    const saved = JSON.parse(
      await (updateFileContent.mock.calls[0][1] as Blob).text()
    ) as { id: string; status: string }[];
    expect(saved.map((q) => q.status)).toEqual(['done', 'active']);
  });

  it('takes in a student who joins again after the first join was drained', async () => {
    render(
      <NextUpWidget
        widget={{
          ...buildWidget({
            isActive: true,
            activeDriveFileId: 'queue-file',
            createdAt: Date.now(),
          }),
          id: 'nextup-rejoin',
        }}
      />
    );
    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      entriesListener?.(joinSnap(1, 'uid-a'));
      await Promise.resolve();
    });
    await act(async () => {
      entriesListener?.(joinSnap(1, 'uid-a'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await waitFor(() => expect(mockDeleteDoc).toHaveBeenCalled());
    // The entry doc is keyed by the student, so the second join reuses its id.
    await act(async () => {
      entriesListener?.(joinSnap(2, 'uid-a'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    const lastSaved = JSON.parse(
      await (updateFileContent.mock.calls.at(-1)?.[1] as Blob).text()
    ) as { id: string }[];
    expect(lastSaved.map((item) => item.id)).toEqual(['uid-a_1', 'uid-a_2']);
  });

  it('never reads or writes a queue file outside the NextUp folder', async () => {
    downloadFile.mockClear();
    sessionFile = 'foreign-file-1';
    render(
      <NextUpWidget
        widget={{
          ...buildWidget({
            isActive: true,
            activeDriveFileId: 'foreign-file-1',
            createdAt: Date.now(),
          }),
          id: 'nextup-foreign',
        }}
      />
    );
    await act(async () => {
      entriesListener?.(entrySnap('a'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(isInAppFolder).toHaveBeenCalledWith('foreign-file-1', ['NextUp']);
    expect(downloadFile).not.toHaveBeenCalled();
    expect(updateFileContent).not.toHaveBeenCalled();
  });

  it('never reads or writes a queue file the session record does not bind to the widget', async () => {
    downloadFile.mockClear();
    updateFileContent.mockClear();
    sessionFile = 'queue-file';
    render(
      <NextUpWidget
        widget={{
          ...buildWidget({
            isActive: true,
            activeDriveFileId: 'other-queue-file',
            createdAt: Date.now(),
          }),
          id: 'nextup-retargeted',
        }}
      />
    );
    await act(async () => {
      entriesListener?.(entrySnap('a'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(downloadFile).not.toHaveBeenCalled();
    expect(updateFileContent).not.toHaveBeenCalled();
  });
  it('leaves the owner’s queue and join link alone when the widget ids were copied onto another board', async () => {
    downloadFile.mockClear();
    updateFileContent.mockClear();
    mockUpdateDoc.mockClear();
    entriesListener = null;
    sessionFile = 'queue-file';
    sessionBoard = 'owners-own-board';
    render(
      <NextUpWidget
        widget={{
          ...buildWidget({
            isActive: true,
            activeDriveFileId: 'queue-file',
            createdAt: new Date('2020-01-01').getTime(),
          }),
          id: 'nextup-copied',
        }}
      />
    );
    await act(async () => {
      entriesListener?.(entrySnap('a'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    sessionBoard = 'board-1';

    expect(entriesListener).toBeNull();
    expect(downloadFile).not.toHaveBeenCalled();
    expect(updateFileContent).not.toHaveBeenCalled();
    expect(mockUpdateDoc).not.toHaveBeenCalled();
  });
});
