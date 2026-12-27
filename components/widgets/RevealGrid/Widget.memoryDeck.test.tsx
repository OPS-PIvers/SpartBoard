import { render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_GLOBAL_STYLE } from '@/types';
import type { RevealGridConfig, WidgetData } from '@/types';
import { RevealGridWidget } from './Widget';
import {
  useDashboardActions,
  useGlobalStyle,
  useIsActiveBoardReadOnly,
  type DashboardActions,
} from '@/context/dashboardCanvasStore';

vi.mock('@/context/dashboardCanvasStore');

const card = (id: string, frontContent: string, backContent: string) =>
  ({
    id,
    frontContent,
    backContent,
    isRevealed: false,
  }) as RevealGridConfig['cards'][number];

const updateWidget = vi.fn();

const setup = (start: RevealGridConfig) => {
  const live = { config: start };
  const view = () => (
    <RevealGridWidget
      widget={
        {
          id: 'w1',
          type: 'reveal-grid',
          config: live.config,
        } as unknown as WidgetData
      }
    />
  );
  const { rerender } = render(view());
  const patch = (next: Partial<RevealGridConfig>) => {
    live.config = { ...live.config, ...next };
    rerender(view());
  };
  const savedDeck = () =>
    (updateWidget.mock.lastCall as [string, { config: RevealGridConfig }])[1]
      .config.memoryCards ?? [];
  return { patch, savedDeck };
};

describe('Reveal Grid memory game', () => {
  beforeEach(() => {
    updateWidget.mockClear();
    vi.mocked(useGlobalStyle).mockReturnValue(DEFAULT_GLOBAL_STYLE);
    vi.mocked(useIsActiveBoardReadOnly).mockReturnValue(false);
    vi.mocked(useDashboardActions).mockReturnValue({
      updateWidget,
    } as unknown as DashboardActions);
  });

  it('deals the new cards when the set changes', () => {
    const { patch, savedDeck } = setup({
      cards: [card('a', 'dog', 'perro')],
      columns: 3,
      revealMode: 'flip',
      isMemoryMode: true,
      memoryCards: [],
    });
    const words = () =>
      savedDeck()
        .map((c) => c.content)
        .sort();
    expect(words()).toEqual(['dog', 'perro']);
    patch({ memoryCards: savedDeck(), cards: [card('b', 'cat', 'gato')] });
    expect(words()).toEqual(['cat', 'gato']);
  });

  it('keeps a game in progress when nothing about the cards changed', () => {
    const { patch } = setup({
      cards: [card('a', 'dog', 'perro')],
      columns: 3,
      revealMode: 'flip',
      isMemoryMode: true,
      memoryCards: [
        {
          id: 'm1',
          originalId: 'a',
          content: 'perro',
          type: 'definition',
          isRevealed: true,
          isMatched: false,
        },
        {
          id: 'm2',
          originalId: 'a',
          content: 'dog',
          type: 'term',
          isRevealed: false,
          isMatched: false,
        },
      ],
    });
    patch({ columns: 4 });
    expect(updateWidget).not.toHaveBeenCalled();
  });
});
