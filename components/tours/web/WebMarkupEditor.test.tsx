import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { WebMarkupEditor } from './WebMarkupEditor';
import type { TourMarkupShape } from '@/types';

const shapes: TourMarkupShape[] = [
  { id: 'b1', kind: 'box', x: 0.2, y: 0.2, w: 0.3, h: 0.3 },
];

const setup = () => {
  const onCommit = vi.fn();
  const onSelect = vi.fn();
  render(
    <WebMarkupEditor
      shapes={shapes}
      width={1000}
      height={800}
      tool={null}
      selectedId={null}
      onSelect={onSelect}
      onCommit={onCommit}
      label="Drawing"
    />
  );
  const surface = screen.getByRole('application');
  surface.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: 1000, height: 800 }) as DOMRect;
  return { onCommit, onSelect, surface };
};

describe('WebMarkupEditor', () => {
  it('commits nothing when a click only selects a shape', () => {
    const { onCommit, onSelect, surface } = setup();
    const at = { clientX: 300, clientY: 240 };
    fireEvent.pointerDown(screen.getByTestId('web-markup-shape'), at);
    fireEvent.pointerMove(surface, at);
    fireEvent.pointerUp(surface, at);
    expect(onSelect).toHaveBeenCalledWith('b1');
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('commits a drag', () => {
    const { onCommit, surface } = setup();
    fireEvent.pointerDown(screen.getByTestId('web-markup-shape'), {
      clientX: 300,
      clientY: 240,
    });
    fireEvent.pointerMove(surface, { clientX: 400, clientY: 240 });
    fireEvent.pointerUp(surface, { clientX: 400, clientY: 240 });
    expect(onCommit).toHaveBeenCalledTimes(1);
  });
});
