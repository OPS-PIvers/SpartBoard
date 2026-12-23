import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { onDemandComponent } from '@/utils/onDemandComponent';
import { isLoadingOptionalChunk } from '@/utils/chunkLoadError';

const Hello: React.FC<{ name: string }> = ({ name }) => <p>hello {name}</p>;
const fallbacks = { loading: <p>loading</p>, failed: <p>failed</p> };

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
    const load = vi
      .fn<() => Promise<typeof Hello>>()
      .mockRejectedValueOnce(
        new Error('Failed to fetch dynamically imported module')
      )
      .mockResolvedValue(Hello);
    const part = onDemandComponent(load, fallbacks);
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
});
