import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@/i18n';
import { ReadAloudPreviewButton } from '@/components/quiz/readAloud/ReadAloudPreviewButton';

vi.mock('@/utils/quizReadAloudApi', () => ({
  synthesizeQuizAudio: vi.fn(({ voice }: { voice: string }) =>
    Promise.resolve({ path: voice })
  ),
  resolveReadAloudUrl: vi.fn((path: string) =>
    Promise.resolve(`https://example.test/${path}.mp3`)
  ),
}));

const pause = vi.fn();

beforeEach(() => {
  pause.mockClear();
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(pause);
});
afterEach(() => vi.restoreAllMocks());

const sample = (voice: string, label: string) => (
  <ReadAloudPreviewButton
    key={voice}
    language="en"
    voice={voice}
    label={label}
  />
);

const playBoth = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'First voice' }));
  await screen.findByRole('button', { name: 'Stop' });
  fireEvent.click(screen.getByRole('button', { name: 'Second voice' }));
};

describe('ReadAloudPreviewButton with two samples', () => {
  it('returns the first button to idle when the second starts', async () => {
    render(
      <>
        {sample('a', 'First voice')}
        {sample('b', 'Second voice')}
      </>
    );
    await playBoth();
    expect(
      await screen.findByRole('button', { name: 'First voice' })
    ).toBeInTheDocument();
    expect(await screen.findAllByRole('button', { name: 'Stop' })).toHaveLength(
      1
    );
  });

  it('leaves the playing sample alone when the first button goes away', async () => {
    const { rerender } = render(
      <>
        {sample('a', 'First voice')}
        {sample('b', 'Second voice')}
      </>
    );
    await playBoth();
    await screen.findByRole('button', { name: 'First voice' });
    pause.mockClear();
    rerender(<>{sample('b', 'Second voice')}</>);
    expect(pause).not.toHaveBeenCalled();
  });
});
