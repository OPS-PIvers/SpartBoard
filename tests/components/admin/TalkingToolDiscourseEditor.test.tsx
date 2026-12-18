import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TalkingToolDiscourseEditor } from '@/components/admin/TalkingToolDiscourseEditor';
import { BuildingTalkingToolContent } from '@/types';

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

const start: BuildingTalkingToolContent = {
  starters: [{ id: 's1', text: 'I agree because' }],
  signals: [{ id: 'g1', label: 'Agreeing' }],
};

const Harness = () => {
  const [content, setContent] = useState<
    BuildingTalkingToolContent | undefined
  >(start);
  return (
    <>
      <TalkingToolDiscourseEditor content={content} onChange={setContent} />
      <output data-testid="state">{JSON.stringify(content)}</output>
    </>
  );
};

describe('TalkingToolDiscourseEditor', () => {
  it('keeps edits made while a picture is uploading', async () => {
    render(<Harness />);

    fireEvent.click(screen.getByLabelText('Choose a picture for Agreeing'));
    const file = new File(['x'], 'agree.png', { type: 'image/png' });
    const input = document.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;
    await act(() => {
      fireEvent.change(input, { target: { files: [file] } });
      return Promise.resolve();
    });

    fireEvent.change(screen.getByDisplayValue('I agree because'), {
      target: { value: 'I agree because of the text' },
    });

    await act(() => {
      resolveUpload('https://example.test/agree.png');
      return Promise.resolve();
    });

    const saved = JSON.parse(
      screen.getByTestId('state').textContent ?? '{}'
    ) as BuildingTalkingToolContent;
    expect(saved.starters[0].text).toBe('I agree because of the text');
    expect(saved.signals[0].imageUrl).toBe('https://example.test/agree.png');
  });

  it('starts a building from the shared Arts & Letters stems', () => {
    const onChange = vi.fn();
    render(
      <TalkingToolDiscourseEditor
        content={undefined}
        onChange={onChange}
        defaultCategories={[
          {
            id: 'c',
            label: 'Listen',
            color: '#000000',
            icon: 'Ear',
            stems: [],
          },
        ]}
      />
    );

    fireEvent.click(
      screen.getByRole('button', { name: /Use Arts & Letters stems/ })
    );

    expect(onChange).toHaveBeenCalledWith({
      starters: [],
      signals: [],
      categories: [
        {
          id: expect.not.stringMatching(/^c$/) as string,
          label: 'Listen',
          color: '#000000',
          icon: 'Ear',
          stems: [],
        },
      ],
    });
  });
});
