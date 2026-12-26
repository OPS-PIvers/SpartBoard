import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WidgetData } from '@/types';
import { RemoteWebcamControl } from './RemoteWebcamControl';

class UndecodableImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  set src(_value: string) {
    setTimeout(() => this.onerror?.(), 0);
  }
}

describe('RemoteWebcamControl', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('frees the button and says so when the picture cannot be decoded', async () => {
    vi.stubGlobal('Image', UndecodableImage);
    const update = vi.fn();
    const { container } = render(
      <RemoteWebcamControl
        widget={{ id: 'w1', config: {} } as unknown as WidgetData}
        updateWidget={update}
      />
    );
    const input = container.querySelector('input') as HTMLInputElement;
    fireEvent.change(input, {
      target: {
        files: [new File(['x'], 'a.heic', { type: 'image/heic' })],
      },
    });

    expect(
      await screen.findByText("Couldn't open that picture. Try another one.")
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /take photo/i })).toBeEnabled()
    );
    expect(update).not.toHaveBeenCalled();
  });
});
