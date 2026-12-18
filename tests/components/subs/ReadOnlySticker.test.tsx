import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { WidgetData } from '@/types';

vi.mock('@/components/widgets/stickers/StickerItemWidget', () => ({
  StickerItemWidget: ({ widget }: { widget: WidgetData }) => (
    <div data-testid="stub-sticker-content">{widget.id}</div>
  ),
}));

import { ReadOnlySticker } from '@/components/subs/SubBoardCanvas';

function makeSticker(): WidgetData {
  return {
    id: 'stk-1',
    type: 'sticker',
    x: 100,
    y: 100,
    w: 80,
    h: 80,
    z: 1,
    config: { color: 'amber', icon: 'Star' },
  } as unknown as WidgetData;
}

describe('ReadOnlySticker (sub portal sticker lock)', () => {
  it('renders the sticker content', () => {
    render(<ReadOnlySticker widget={makeSticker()} />);
    expect(screen.getByTestId('stub-sticker-content')).toBeTruthy();
  });

  it('applies pointer-events: none on the wrapper to block drag/resize', () => {
    render(<ReadOnlySticker widget={makeSticker()} />);
    const wrapper = screen.getByTestId('readonly-sticker-wrapper');
    expect(wrapper.style.pointerEvents).toBe('none');
  });

  it('does NOT apply absolute positioning (avoids double-offset bug)', () => {
    render(<ReadOnlySticker widget={makeSticker()} />);
    const wrapper = screen.getByTestId('readonly-sticker-wrapper');
    expect(wrapper.style.position).toBe('');
    expect(wrapper.style.left).toBe('');
    expect(wrapper.style.top).toBe('');
  });
});
