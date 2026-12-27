import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import { onDemandComponent } from '@/utils/onDemandComponent';
import { isLoadingOptionalChunk } from '@/utils/chunkLoadError';
import { usePreloadWhiteboardCapture } from '@/components/quiz/onDemandStudentParts';

const { captureFetched, attemptChunkReload } = vi.hoisted(() => ({
  captureFetched: vi.fn(),
  attemptChunkReload: vi.fn(() => true),
}));

vi.mock('@/components/quiz/recording/WhiteboardResponseCapture', () => {
  captureFetched();
  return { WhiteboardResponseCapture: () => null };
});

vi.mock('@/utils/chunkLoadError', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/utils/chunkLoadError')>()),
  attemptChunkReload,
}));

const Hello: React.FC<{ name: string }> = ({ name }) => <p>hello {name}</p>;

const fallbacks = {
  loading: () => <p>loading</p>,
  failed: (_props: unknown, retry: () => Promise<void>) => (
    <button type="button" onClick={() => void retry()}>
      failed
    </button>
  ),
};

const chunkError = () =>
  new Error('Failed to fetch dynamically imported module');

const failingOnce = () =>
  vi
    .fn<() => Promise<typeof Hello>>()
    .mockRejectedValueOnce(chunkError())
    .mockResolvedValue(Hello);

beforeEach(() => {
  attemptChunkReload.mockClear();
});

describe('onDemandComponent', () => {
  it('loads on first use, as an optional chunk, and renders with its props', async () => {
    let optional = false;
    const load = vi.fn(() => {
      optional = isLoadingOptionalChunk();
      return Promise.resolve(Hello);
    });
    const part = onDemandComponent(load, fallbacks);
    expect(load).not.toHaveBeenCalled();

    render(<part.Component name="Ada" />);

    expect(await screen.findByText('hello Ada')).toBeInTheDocument();
    expect(optional).toBe(true);
  });

  it('keeps the page up when the download fails and retries when back online', async () => {
    const part = onDemandComponent(failingOnce(), fallbacks);
    render(
      <>
        <p>rest of the quiz</p>
        <part.Component name="Ada" />
      </>
    );

    expect(await screen.findByText('failed')).toBeInTheDocument();
    expect(screen.getByText('rest of the quiz')).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event('online'));
    });

    expect(await screen.findByText('hello Ada')).toBeInTheDocument();
  });

  it('retries in place without reloading the page', async () => {
    const part = onDemandComponent(failingOnce(), fallbacks);
    render(<part.Component name="Ada" />);

    fireEvent.click(await screen.findByText('failed'));

    expect(await screen.findByText('hello Ada')).toBeInTheDocument();
    expect(attemptChunkReload).not.toHaveBeenCalled();
  });

  it('reloads only when the retry fails too', async () => {
    const load = vi
      .fn<() => Promise<typeof Hello>>()
      .mockRejectedValue(chunkError());
    const part = onDemandComponent(load, fallbacks);
    render(<part.Component name="Ada" />);
    const retry = await screen.findByText('failed');
    expect(attemptChunkReload).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(retry);
      await Promise.resolve();
    });

    await vi.waitFor(() => expect(attemptChunkReload).toHaveBeenCalledOnce());
  });
});

describe('usePreloadWhiteboardCapture', () => {
  const question = {
    type: 'free-response' as const,
    recording: {
      mode: 'whiteboard' as const,
      prepSeconds: 0,
      limitSeconds: 60,
      prepExpiry: 'armed' as const,
      takeLimit: null,
    },
  };
  const session = {
    mediaResponseEnabled: true,
    whiteboardResponseEnabled: true,
    publicQuestions: [question],
  };

  it('fetches only when a question resolves to whiteboard', async () => {
    for (const unneeded of [
      null,
      { ...session, whiteboardResponseEnabled: false },
      { ...session, mediaResponseEnabled: false },
      { ...session, publicQuestions: [{ type: 'MC' as const }] },
    ]) {
      renderHook(() => usePreloadWhiteboardCapture(unneeded));
    }
    await vi.dynamicImportSettled();
    expect(captureFetched).not.toHaveBeenCalled();

    renderHook(() => usePreloadWhiteboardCapture(session));
    await vi.dynamicImportSettled();
    expect(captureFetched).toHaveBeenCalledOnce();
  });
});
