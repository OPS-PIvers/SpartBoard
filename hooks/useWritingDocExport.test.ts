// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useWritingDocExport } from './useWritingDocExport';
import { resetWritingDocExports } from '@/utils/writingDocExportStore';

const m = vi.hoisted(() => ({
  ensureGoogleScope: vi.fn(),
  create: vi.fn(),
  load: vi.fn(() => Promise.resolve('<p>Hi</p>')),
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    ensureGoogleScope: m.ensureGoogleScope,
    refreshGoogleToken: vi.fn(),
    isExternalUser: false,
  }),
}));
vi.mock('@/hooks/useViewAsOutward', () => ({
  useViewAsOutward: () => ({ active: false, locked: false }),
}));
vi.mock('@/hooks/useWritingResults', () => ({
  fetchWritingDraftHtml: m.load,
}));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('@/utils/googleDriveService', () => ({
  GoogleDriveService: class {
    createGoogleDocFromHtml = m.create;
    getFolderPath = () => Promise.resolve('f1');
  },
}));

const students = [
  { studentUid: 'a', name: 'Chen, Liam', draftId: '1' },
  { studentUid: 'b', name: 'Johnson, Noah', draftId: '1' },
];

const setup = (submitted = students) =>
  renderHook((latest) => useWritingDocExport('s1', 'Essay', latest), {
    initialProps: submitted,
  });

describe('useWritingDocExport', () => {
  beforeEach(() => {
    resetWritingDocExports();
    m.ensureGoogleScope.mockReset().mockResolvedValue('token');
    m.create
      .mockReset()
      .mockImplementation((name: string) =>
        Promise.resolve({ id: name, webViewLink: `link:${name}` })
      );
  });

  it('retries only the students who did not export', async () => {
    m.create.mockRejectedValueOnce(new Error('500'));
    const { result } = setup();
    await act(() => result.current.run(students));
    expect(result.current.failed).toEqual([students[0]]);
    m.create.mockClear();
    await act(() => result.current.retry());
    expect(m.create).toHaveBeenCalledTimes(1);
    expect(m.create.mock.calls[0][0]).toBe('Essay - Chen, Liam');
    expect(result.current.failed).toEqual([]);
    expect(result.current.link?.kind).toBe('folder');
  });

  it('links one student to the Doc itself', async () => {
    const { result } = setup();
    await act(() => result.current.run([students[0]]));
    expect(result.current.link).toEqual({
      kind: 'doc',
      url: 'link:Essay - Chen, Liam',
    });
  });

  it('asks for Drive access and says so when none is given', async () => {
    m.ensureGoogleScope.mockResolvedValue(null);
    const { result } = setup();
    await act(() => result.current.run(students));
    expect(m.ensureGoogleScope).toHaveBeenCalledWith('drive.file', {
      interactive: true,
    });
    expect(result.current.error).toContain('Google Drive access is required');
    expect(m.create).not.toHaveBeenCalled();
  });

  it('keeps earlier failures when another student is exported', async () => {
    m.create.mockRejectedValue(new Error('500'));
    const { result } = setup();
    await act(() => result.current.run(students));
    m.create.mockResolvedValue({ id: 'x', webViewLink: 'link:x' });
    await act(() => result.current.run([students[0]]));
    expect(result.current.failed).toEqual([students[1]]);
    expect(result.current.link?.kind).toBe('folder');
  });

  it('retries with the draft submitted since the first try', async () => {
    m.create.mockRejectedValueOnce(new Error('500'));
    const { result, rerender } = setup();
    await act(() => result.current.run([students[0]]));
    rerender([{ ...students[0], draftId: '2' }]);
    m.load.mockClear();
    await act(() => result.current.retry());
    expect(m.load).toHaveBeenCalledWith('s1', 'a', '2');
  });

  it('keeps the run when Results is closed and reopened', async () => {
    let fail: (error: Error) => void = () => undefined;
    m.create.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          fail = reject;
        })
    );
    const first = setup();
    let running: Promise<void> = Promise.resolve();
    act(() => {
      running = first.result.current.run(students);
    });
    first.unmount();
    const second = setup();
    expect(second.result.current.exporting).toBe(true);
    await act(() => second.result.current.run(students));
    await vi.waitFor(() => expect(m.create).toHaveBeenCalledTimes(1));
    await act(async () => {
      fail(new Error('500'));
      await running;
    });
    expect(m.create).toHaveBeenCalledTimes(2);
    expect(second.result.current.exporting).toBe(false);
    expect(second.result.current.failed).toEqual([students[0]]);
    expect(second.result.current.link?.kind).toBe('folder');
  });
});
