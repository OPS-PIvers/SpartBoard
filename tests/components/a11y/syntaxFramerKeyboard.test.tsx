import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SyntaxFramerWidget } from '@/components/widgets/SyntaxFramer/Widget';
import type { WidgetData } from '@/types';

const updateWidget =
  vi.fn<
    (
      id: string,
      update: { config: { tokens: { isMasked: boolean; color?: string }[] } }
    ) => void
  >();
vi.mock('@/context/dashboardCanvasStore', () => ({
  useDashboardActions: () => ({ updateWidget }),
}));

const widget = {
  id: 'w',
  type: 'syntax-framer',
  config: {
    tokens: [{ id: 't1', value: 'cat', isMasked: false }],
  },
} as unknown as WidgetData;

describe('syntax framer keyboard', () => {
  it('masks on Enter and colors on Shift+Enter', () => {
    updateWidget.mockClear();
    render(<SyntaxFramerWidget widget={widget} />);
    const word = screen.getByRole('button', { name: 'Token: cat' });
    fireEvent.keyDown(word, { key: 'Enter', code: 'Enter' });
    fireEvent.keyDown(word, { key: 'Enter', code: 'Enter', shiftKey: true });
    fireEvent.keyDown(word, { key: 'Enter', code: 'Enter', repeat: true });
    expect(updateWidget).toHaveBeenCalledTimes(2);
    expect(updateWidget.mock.calls[0][1].config.tokens[0].isMasked).toBe(true);
    expect(updateWidget.mock.calls[1][1].config.tokens[0].color).toBeDefined();
  });

  it('keeps Space for keyboard reordering', () => {
    updateWidget.mockClear();
    render(<SyntaxFramerWidget widget={widget} />);
    const word = screen.getByRole('button', { name: 'Token: cat' });
    expect(fireEvent.keyDown(word, { key: ' ', code: 'Space' })).toBe(false);
    expect(updateWidget).not.toHaveBeenCalled();
  });
});
