import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  render,
  screen,
  cleanup,
  fireEvent,
  act,
} from '@testing-library/react';
import { LibraryItemCard } from '@/components/common/library/LibraryItemCard';

afterEach(cleanup);

class ResizeObserverSpy {
  static instances: ResizeObserverSpy[] = [];
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
  constructor(public callback: ResizeObserverCallback) {
    ResizeObserverSpy.instances.push(this);
  }
}

describe('LibraryItemCard overflow menu — closes on host widget resize', () => {
  it('closes when the [data-draggable-window] ancestor resizes (e.g. Alt+M maximize/restore)', () => {
    ResizeObserverSpy.instances.length = 0;
    vi.stubGlobal('ResizeObserver', ResizeObserverSpy);

    render(
      <div data-draggable-window="">
        <LibraryItemCard
          id="card-1"
          title="Test card"
          sortable={false}
          secondaryActions={[
            { id: 'delete', label: 'Delete', onClick: vi.fn() },
          ]}
        />
      </div>
    );

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();

    expect(ResizeObserverSpy.instances).toHaveLength(1);
    const instance = ResizeObserverSpy.instances[0];
    act(() => {
      instance.callback([], instance);
    });
    expect(screen.getByRole('menu')).toBeInTheDocument();

    act(() => {
      instance.callback([], instance);
    });

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
