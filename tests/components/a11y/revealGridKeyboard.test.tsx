import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { RevealGridWidget } from '@/components/widgets/RevealGrid/Widget';
import type { WidgetData } from '@/types';

const updateWidget =
  vi.fn<
    (
      id: string,
      update: { config: { cards: { isRevealed?: boolean }[] } }
    ) => void
  >();
vi.mock('@/context/dashboardCanvasStore', () => ({
  useDashboardActions: () => ({ updateWidget }),
  useGlobalStyle: () => ({ fontFamily: 'sans' }),
  useIsActiveBoardReadOnly: () => false,
}));

const widget = (config: Record<string, unknown>) =>
  ({ id: 'w', type: 'reveal-grid', config }) as unknown as WidgetData;

const cards = [{ id: 'c1', frontContent: 'Ion', backContent: 'Charged atom' }];

describe('reveal grid keyboard', () => {
  it('flips exactly once per activation and per pointer click', () => {
    updateWidget.mockClear();
    render(<RevealGridWidget widget={widget({ cards })} />);
    const target = screen.getByRole('button', { name: 'Ion' });
    expect(target).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(target);
    expect(updateWidget).toHaveBeenCalledTimes(1);
    expect(updateWidget.mock.calls[0][1].config.cards[0].isRevealed).toBe(true);
    fireEvent.click(screen.getAllByText('Ion')[0]);
    expect(updateWidget).toHaveBeenCalledTimes(2);
  });

  it('takes pointer clicks and ignores a held key', () => {
    render(<RevealGridWidget widget={widget({ cards })} />);
    const target = screen.getByRole('button', { name: 'Ion' });
    expect(target.className).not.toContain('pointer-events-none');
    expect(fireEvent.keyDown(target, { key: 'Enter', repeat: true })).toBe(
      false
    );
  });

  it('describes the answer while Show Answers is on', () => {
    render(<RevealGridWidget widget={widget({ cards })} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Show Answers' }));
    expect(
      screen.getByRole('button', { name: 'Ion' })
    ).toHaveAccessibleDescription(/Charged atom/);
  });

  it('names a face-down memory card by its number', () => {
    updateWidget.mockClear();
    render(
      <RevealGridWidget
        widget={widget({
          cards,
          isMemoryMode: true,
          memoryCards: [
            {
              id: 'm1',
              originalId: 'c1',
              content: 'Ion',
              type: 'term',
              isRevealed: false,
              isMatched: false,
            },
            {
              id: 'm2',
              originalId: 'c1',
              content: 'Charged atom',
              type: 'definition',
              isRevealed: false,
              isMatched: false,
            },
          ],
        })}
      />
    );
    expect(screen.queryByRole('button', { name: 'Ion' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '1' }));
    expect(updateWidget).toHaveBeenCalledTimes(1);
  });
});
