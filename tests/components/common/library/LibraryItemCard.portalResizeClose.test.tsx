import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { createPortal } from 'react-dom';
import {
  render,
  screen,
  cleanup,
  fireEvent,
  act,
} from '@testing-library/react';
import { LibraryItemCard } from '@/components/common/library/LibraryItemCard';
import { WidgetHostContext } from '@/components/common/WidgetHostContext';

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

const ModalLikePortal: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const portalRoot = document.createElement('div');
  document.body.appendChild(portalRoot);
  return createPortal(children, portalRoot);
};

describe('LibraryItemCard overflow menu — closes on host resize across a Modal portal', () => {
  it('observes the real widget host (via context) even when rendered inside a Modal portal', () => {
    ResizeObserverSpy.instances.length = 0;
    vi.stubGlobal('ResizeObserver', ResizeObserverSpy);

    const hostRef = { current: document.createElement('div') };
    hostRef.current.setAttribute('data-draggable-window', '');
    document.body.appendChild(hostRef.current);

    render(
      <WidgetHostContext.Provider value={hostRef}>
        <ModalLikePortal>
          <LibraryItemCard
            id="card-1"
            title="Test card"
            sortable={false}
            secondaryActions={[
              { id: 'delete', label: 'Delete', onClick: vi.fn() },
            ]}
          />
        </ModalLikePortal>
      </WidgetHostContext.Provider>
    );

    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();

    expect(ResizeObserverSpy.instances).toHaveLength(1);
    const instance = ResizeObserverSpy.instances[0];
    expect(instance.observe).toHaveBeenCalledWith(hostRef.current);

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
