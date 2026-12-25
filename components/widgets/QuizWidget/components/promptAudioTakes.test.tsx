import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  createPromptAudioTakeLedger,
  PromptAudioTakesContext,
  usePromptAudioTakeCleanup,
  type PromptAudioTakeLedger,
} from './promptAudioTakes';
import { usePromptAudio } from './usePromptAudio';
import type { PromptAudioTake } from './usePromptAudioRecorder';

const deleteFile = vi.fn<(id: string) => Promise<void>>();
const drive = { deleteFile };
let driveService: typeof drive | null = drive;

vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({ driveService }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showAlert: vi.fn() }),
}));
vi.mock('@/utils/driveAssetUpload', () => ({
  uploadDriveAsset: vi.fn(() => Promise.resolve({ id: 'uploaded-take' })),
}));
let capturedOnTake: ((take: PromptAudioTake) => void) | null = null;
vi.mock('./usePromptAudioRecorder', () => ({
  usePromptAudioRecorder: (opts: {
    onTake: (take: PromptAudioTake) => void;
  }) => {
    capturedOnTake = opts.onTake;
    return { phase: 'idle', elapsed: 0, start: vi.fn(), stop: vi.fn() };
  },
}));

const withAudio = (...ids: string[]) => ({
  questions: ids.map((id, i) => ({
    id: `q${i}`,
    promptAudio: { driveFileId: id, durationSec: 2, mimeType: 'audio/mp4' },
  })),
});

beforeEach(() => {
  deleteFile.mockReset();
  deleteFile.mockResolvedValue(undefined);
  driveService = drive;
  capturedOnTake = null;
});

describe('createPromptAudioTakeLedger', () => {
  it('releases only takes that never reached a save', () => {
    const ledger = createPromptAudioTakeLedger();
    ledger.recorded('take-a');
    ledger.recorded('take-b');
    ledger.keep(withAudio('take-a'));
    expect(ledger.release(withAudio())).toEqual(['take-b']);
    expect(ledger.release(withAudio())).toEqual([]);
  });

  it('never releases an id it did not record', () => {
    const ledger = createPromptAudioTakeLedger();
    expect(ledger.release(withAudio())).toEqual([]);
  });

  it('keeps a take the draft still uses elsewhere', () => {
    const ledger = createPromptAudioTakeLedger();
    ledger.recorded('take-a');
    expect(ledger.release(withAudio('take-a'))).toEqual([]);
    expect(ledger.release(withAudio())).toEqual(['take-a']);
  });

  it('does not re-arm a take once a save held it', () => {
    const ledger = createPromptAudioTakeLedger();
    ledger.recorded('take-a');
    ledger.keep(withAudio('take-a'));
    ledger.recorded('take-a');
    expect(ledger.release(withAudio())).toEqual([]);
  });
});

describe('usePromptAudioTakeCleanup', () => {
  it('deletes a replaced take at the first save and spares saved ones', () => {
    const { result, rerender } = renderHook(
      ({ draft }) => usePromptAudioTakeCleanup(draft),
      { initialProps: { draft: withAudio() } }
    );
    act(() => {
      result.current.ledger.recorded('first');
      result.current.ledger.recorded('second');
    });
    rerender({ draft: withAudio('second') });
    act(() => result.current.saving(withAudio('second')));
    expect(deleteFile.mock.calls).toEqual([['first']]);

    act(() => result.current.ledger.recorded('third'));
    rerender({ draft: withAudio('third') });
    act(() => result.current.saving(withAudio('third')));
    expect(deleteFile.mock.calls).toEqual([['first']]);
  });

  it('keeps a take a duplicated question still holds', () => {
    const { result, rerender } = renderHook(
      ({ draft }) => usePromptAudioTakeCleanup(draft),
      { initialProps: { draft: withAudio() } }
    );
    act(() => result.current.ledger.recorded('shared'));
    rerender({ draft: withAudio('shared', 'replacement') });
    act(() => result.current.saving(withAudio('replacement')));
    expect(deleteFile).not.toHaveBeenCalled();
  });

  it('keeps takes sent to a bank', () => {
    const { result, rerender } = renderHook(
      ({ draft }) => usePromptAudioTakeCleanup(draft),
      { initialProps: { draft: withAudio() } }
    );
    act(() => {
      result.current.ledger.recorded('banked');
      result.current.ledger.keep([
        { bankId: 'b1' },
        withAudio('banked').questions,
      ]);
    });
    rerender({ draft: withAudio() });
    act(() => result.current.saving(withAudio()));
    expect(deleteFile).not.toHaveBeenCalled();
  });

  it('deletes dropped unsaved takes when the editor closes', () => {
    const { result, rerender, unmount } = renderHook(
      ({ draft }) => usePromptAudioTakeCleanup(draft),
      { initialProps: { draft: withAudio() } }
    );
    act(() => {
      result.current.ledger.recorded('dropped');
      result.current.ledger.recorded('current');
    });
    rerender({ draft: withAudio('current') });
    unmount();
    expect(deleteFile.mock.calls).toEqual([['dropped']]);
  });

  it('deletes nothing without Drive', () => {
    driveService = null;
    const { result } = renderHook(() => usePromptAudioTakeCleanup(withAudio()));
    act(() => {
      result.current.ledger.recorded('dropped');
      result.current.saving(withAudio());
    });
    expect(deleteFile).not.toHaveBeenCalled();
  });
});

describe('usePromptAudio', () => {
  it('records each uploaded take in the editor ledger', async () => {
    const recorded = vi.fn();
    const ledger: PromptAudioTakeLedger = {
      recorded,
      keep: vi.fn(),
      release: vi.fn(() => []),
    };
    const onChange = vi.fn();
    renderHook(() => usePromptAudio(undefined, onChange), {
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <PromptAudioTakesContext value={ledger}>
          {children}
        </PromptAudioTakesContext>
      ),
    });
    await act(async () => {
      capturedOnTake?.({
        blob: new Blob(['x']),
        mimeType: 'audio/mp4',
        durationSec: 2,
      });
      await Promise.resolve();
    });
    expect(recorded).toHaveBeenCalledWith('uploaded-take');
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ driveFileId: 'uploaded-take' })
    );
  });
});
