import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TalkingToolConfigurationPanel } from '@/components/admin/TalkingToolConfigurationPanel';
import type { TalkingToolGlobalConfig } from '@/types';

vi.mock('@/hooks/useGooglePicker', () => ({
  useGooglePicker: () => ({ openPicker: vi.fn(), isConnected: true }),
}));
vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({ getDriveFileAsBlob: vi.fn() }),
}));

let resolveUpload: (url: string) => void = () => undefined;
vi.mock('@/hooks/useStorage', () => ({
  useStorage: () => ({
    uploadAdminWorkSymbol: () =>
      new Promise<string>((resolve) => {
        resolveUpload = resolve;
      }),
  }),
}));

const start: Partial<TalkingToolGlobalConfig> = {
  categories: [
    {
      id: 'c1',
      label: 'Listen',
      color: '#008ab6',
      icon: 'Ear',
      stems: [{ id: 's1', text: 'Tell me more' }],
    },
  ],
};

const Harness = () => {
  const [config, setConfig] = useState<Partial<TalkingToolGlobalConfig>>(start);
  return (
    <>
      <TalkingToolConfigurationPanel
        config={config}
        onChange={(next) => setConfig(next)}
      />
      <output data-testid="state">{JSON.stringify(config)}</output>
    </>
  );
};

describe('TalkingToolConfigurationPanel stem pictures', () => {
  it('saves a stem picture without losing an edit made during the upload', async () => {
    render(<Harness />);

    fireEvent.click(screen.getByLabelText('Choose a picture for this stem'));
    const file = new File(['x'], 'more.png', { type: 'image/png' });
    const input = document.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;
    await act(() => {
      fireEvent.change(input, { target: { files: [file] } });
      return Promise.resolve();
    });

    fireEvent.change(screen.getByDisplayValue('Tell me more'), {
      target: { value: 'Tell me more about that' },
    });

    await act(() => {
      resolveUpload('https://example.test/more.png');
      return Promise.resolve();
    });

    const saved = JSON.parse(
      screen.getByTestId('state').textContent ?? '{}'
    ) as TalkingToolGlobalConfig;
    expect(saved.categories?.[0].stems[0]).toMatchObject({
      text: 'Tell me more about that',
      imageUrl: 'https://example.test/more.png',
    });
  });
});
