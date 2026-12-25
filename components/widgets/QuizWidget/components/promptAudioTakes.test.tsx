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

const trashFile = vi.fn<(id: string) => Promise<void>>();
const drive = { trashFile };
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
  trashFile.mockReset();
  trashFile.mockResolvedValue(undefined);
  driveService = drive;
  capturedOnTake = null;
});

describe('createPromptAudioTakeLedger', () => {
  it('releases only committed takes that never reached a save', () => {
    const ledger = createPromptAudioTakeLedger();
    ledger.recorded('take-a');
    ledger.recorded('take-b');
    ledger.seen(withAudio('take-a', 'take-b'));
    ledger.keep(withAudio('take-a'));
    expect(ledger.release(withAudio())).toEqual(['take-b']);
    expect(ledger.release(withAudio())).toEqual([]);
  });

  it('never releases a take no committed draft has held', () => {
    const ledger = createPromptAudioTakeLedger();
    ledger.recorded('take-a');
    expect(ledger.release(withAudio())).toEqual([]);
  });

  it('never releases an id it did not record', () => {
    const ledger = createPromptAudioTakeLedger();
    ledger.seen(withAudio('other'));
    expect(ledger.release(withAudio())).toEqual([]);
  });

  it('keeps a take the draft still uses elsewhere', () => {
    const ledger = createPromptAudioTakeLedger();
    ledger.recorded('take-a');
    ledger.seen(withAudio('take-a'));
    expect(ledger.release(withAudio('take-a'))).toEqual([]);
    expect(ledger.release(withAudio())).toEqual(['take-a']);
  });

  it('does not re-arm a take once a save held it', () => {
    const ledger = createPromptAudioTakeLedger();
    ledger.recorded('take-a');
    ledger.keep(withAudio('take-a'));
    ledger.recorded('take-a');
    ledger.seen(withAudio('take-a'));
    expect(ledger.release(withAudio())).toEqual([]);
  });
});

const renderCleanup = () =>
  renderHook(({ draft }) => usePromptAudioTakeCleanup(draft), {
    initialProps: { draft: withAudio() },
  });

describe('usePromptAudioTakeCleanup', () => {
  it('trashes a replaced take at the next save and spares saved ones', () => {
    const { result, rerender } = renderCleanup();
    act(() => result.current.ledger.recorded('first'));
    rerender({ draft: withAudio('first') });
    act(() => result.current.ledger.recorded('second'));
    rerender({ draft: withAudio('second') });
    act(() => result.current.saving(withAudio('second')));
    expect(trashFile.mock.calls).toEqual([['first']]);

    act(() => result.current.ledger.recorded('third'));
    rerender({ draft: withAudio('third') });
    act(() => result.current.saving(withAudio('third')));
    expect(trashFile.mock.calls).toEqual([['first']]);
  });

  it('spares a take recorded while a save runs, before its draft commits', () => {
    const { result } = renderCleanup();
    act(() => {
      result.current.ledger.recorded('T');
      result.current.saving(withAudio());
    });
    expect(trashFile).not.toHaveBeenCalled();
  });

  it('keeps a take a duplicated question still holds', () => {
    const { result, rerender } = renderCleanup();
    act(() => result.current.ledger.recorded('shared'));
    rerender({ draft: withAudio('shared', 'replacement') });
    act(() => result.current.saving(withAudio('replacement')));
    expect(trashFile).not.toHaveBeenCalled();
  });

  it('trashes dropped unsaved takes when the editor unmounts', () => {
    const { result, rerender, unmount } = renderCleanup();
    act(() => {
      result.current.ledger.recorded('dropped');
      result.current.ledger.recorded('current');
    });
    rerender({ draft: withAudio('dropped', 'current') });
    rerender({ draft: withAudio('current') });
    unmount();
    expect(trashFile.mock.calls).toEqual([['dropped']]);
  });

  it('trashes nothing without Drive', () => {
    driveService = null;
    const { result, rerender } = renderCleanup();
    act(() => result.current.ledger.recorded('dropped'));
    rerender({ draft: withAudio('dropped') });
    rerender({ draft: withAudio() });
    act(() => result.current.saving(withAudio()));
    expect(trashFile).not.toHaveBeenCalled();
  });
});

describe('usePromptAudio', () => {
  it('records each uploaded take in the editor ledger', async () => {
    const recorded = vi.fn();
    const ledger: PromptAudioTakeLedger = {
      recorded,
      keep: vi.fn(),
      seen: vi.fn(),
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
