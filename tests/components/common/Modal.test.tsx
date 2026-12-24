import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useState } from 'react';
import {
  render,
  screen,
  fireEvent,
  act,
  cleanup,
} from '@testing-library/react';
import { Modal } from '@/components/common/Modal';

describe('Modal Component', () => {
  const defaultProps = {
    isOpen: true,
    onClose: vi.fn(),
    title: 'Test Modal',
    children: <div>Modal Content</div>,
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    delete (document.body.style as { overflow?: string }).overflow;
    document.body.style.overflow = '';
  });

  it('renders correctly when isOpen is true', () => {
    render(<Modal {...defaultProps} />);
    expect(screen.getByText('Test Modal')).toBeInTheDocument();
    expect(screen.getByText('Modal Content')).toBeInTheDocument();
  });

  it('rounds the bottom corners of whatever sits last', () => {
    const { rerender } = render(<Modal {...defaultProps} />);
    const body = screen.getByText('Modal Content').parentElement;
    expect(body).toHaveClass('rounded-b-2xl');
    rerender(
      <Modal
        {...defaultProps}
        footer={<div className="bg-white">Buttons</div>}
        footerClassName=""
      />
    );
    expect(body).not.toHaveClass('rounded-b-2xl');
    expect(screen.getByText('Buttons').parentElement).toHaveClass(
      'rounded-b-2xl',
      '*:rounded-b-[inherit]'
    );
  });

  it('returns null when isOpen is false', () => {
    const { container } = render(<Modal {...defaultProps} isOpen={false} />);
    expect(container.firstChild).toBeNull();
    expect(screen.queryByText('Test Modal')).not.toBeInTheDocument();
  });

  it('calls onClose when close button is clicked', () => {
    render(<Modal {...defaultProps} />);
    const closeButton = screen.getByLabelText('Close');
    fireEvent.click(closeButton);
    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  it('calls onClose when clicking the backdrop', () => {
    render(<Modal {...defaultProps} />);
    const dialog = screen.getByRole('dialog');
    fireEvent.click(dialog);
    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  it('does not call onClose when clicking inside the modal content', () => {
    render(<Modal {...defaultProps} />);
    const content = screen.getByText('Modal Content');
    fireEvent.click(content);
    expect(defaultProps.onClose).not.toHaveBeenCalled();
  });

  it('calls onClose when a press and release both land on the backdrop', () => {
    render(<Modal {...defaultProps} />);
    const dialog = screen.getByRole('dialog');
    fireEvent.pointerDown(dialog);
    fireEvent.pointerUp(dialog);
    fireEvent.click(dialog);
    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  it('does not call onClose when a drag starts inside the content and ends on the backdrop', () => {
    render(<Modal {...defaultProps} />);
    const dialog = screen.getByRole('dialog');
    const content = screen.getByText('Modal Content');
    fireEvent.pointerDown(content);
    fireEvent.pointerUp(dialog);
    fireEvent.click(dialog);
    expect(defaultProps.onClose).not.toHaveBeenCalled();
  });

  it('does not call onClose when a drag starts on the backdrop and ends inside the content', () => {
    render(<Modal {...defaultProps} />);
    const dialog = screen.getByRole('dialog');
    const content = screen.getByText('Modal Content');
    fireEvent.pointerDown(dialog);
    fireEvent.pointerUp(content);
    fireEvent.click(dialog);
    expect(defaultProps.onClose).not.toHaveBeenCalled();
  });

  it('still closes on a later genuine backdrop click after a drag was ignored', () => {
    render(<Modal {...defaultProps} />);
    const dialog = screen.getByRole('dialog');
    const content = screen.getByText('Modal Content');
    fireEvent.pointerDown(content);
    fireEvent.pointerUp(dialog);
    fireEvent.click(dialog);
    expect(defaultProps.onClose).not.toHaveBeenCalled();

    fireEvent.pointerDown(dialog);
    fireEvent.pointerUp(dialog);
    fireEvent.click(dialog);
    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  it('calls onClose when Escape key is pressed', () => {
    render(<Modal {...defaultProps} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });

  it('does not call onClose when other key is pressed', () => {
    render(<Modal {...defaultProps} />);
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(defaultProps.onClose).not.toHaveBeenCalled();
  });

  it('stops immediate propagation when captureEscape is true and Escape is pressed', () => {
    const stopImmediatePropagationMock = vi.fn();
    render(<Modal {...defaultProps} captureEscape={true} />);

    const event = new KeyboardEvent('keydown', { key: 'Escape' });
    event.stopImmediatePropagation = stopImmediatePropagationMock;

    window.dispatchEvent(event);

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
    expect(stopImmediatePropagationMock).toHaveBeenCalledTimes(1);
  });

  it('renders customHeader if provided', () => {
    render(
      <Modal
        {...defaultProps}
        customHeader={<div data-testid="custom-header">Custom Header</div>}
      />
    );
    expect(screen.getByTestId('custom-header')).toBeInTheDocument();
    expect(screen.queryByText('Test Modal')).not.toBeInTheDocument();
  });

  it('renders footer if provided', () => {
    render(<Modal {...defaultProps} footer={<button>Footer Button</button>} />);
    expect(screen.getByText('Footer Button')).toBeInTheDocument();
  });

  it('renders bare variant correctly', () => {
    render(<Modal {...defaultProps} variant="bare" />);
    expect(screen.queryByText('Test Modal')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Close')).not.toBeInTheDocument();
    expect(screen.getByText('Modal Content')).toBeInTheDocument();
  });

  it('handles nested modals and document body overflow', () => {
    const { unmount: unmount1 } = render(
      <Modal {...defaultProps} title="Modal 1" />
    );
    expect(document.body.style.overflow).toBe('hidden');

    const { unmount: unmount2 } = render(
      <Modal {...defaultProps} title="Modal 2" />
    );
    expect(document.body.style.overflow).toBe('hidden');

    unmount2();
    expect(document.body.style.overflow).toBe('hidden');

    unmount1();
    expect(document.body.style.overflow).toBe('');
  });

  it('uses ariaLabelledby if provided', () => {
    render(<Modal {...defaultProps} ariaLabelledby="custom-id" />);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-labelledby', 'custom-id');
  });

  it('uses ariaLabel if provided', () => {
    render(<Modal {...defaultProps} ariaLabel="Custom Label" />);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-label', 'Custom Label');
  });

  it('falls back to title for aria-label if ariaLabelledby is not provided', () => {
    render(
      <Modal
        {...defaultProps}
        ariaLabel={undefined}
        ariaLabelledby={undefined}
      />
    );
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-label', 'Test Modal');
  });

  it('does not re-run scroll-lock logic when parent re-renders with a new onClose reference', () => {
    const overflowWrites: string[] = [];
    let currentOverflow = '';
    Object.defineProperty(document.body.style, 'overflow', {
      get: () => currentOverflow,
      set: (v: string) => {
        currentOverflow = v;
        overflowWrites.push(v);
      },
      configurable: true,
    });

    const ParentWithInlineOnClose = () => {
      const [_counter, setCounter] = useState(0);
      const onClose = () => setCounter(0);
      return (
        <div>
          <button
            data-testid="trigger-rerender"
            onClick={() => setCounter((c) => c + 1)}
          >
            re-render
          </button>
          <Modal isOpen={true} onClose={onClose} title="Scroll Lock Test">
            Content
          </Modal>
        </div>
      );
    };

    const { unmount } = render(<ParentWithInlineOnClose />);
    expect(overflowWrites).toEqual(['hidden']);
    overflowWrites.length = 0;

    act(() => {
      fireEvent.click(screen.getByTestId('trigger-rerender'));
    });
    act(() => {
      fireEvent.click(screen.getByTestId('trigger-rerender'));
    });
    act(() => {
      fireEvent.click(screen.getByTestId('trigger-rerender'));
    });

    const midRenderWrites = overflowWrites.slice();

    delete (document.body.style as { overflow?: string }).overflow;

    unmount();

    expect(midRenderWrites).toHaveLength(0);
  });

  it('ignores Escape and the backdrop when not dismissible', () => {
    const onClose = vi.fn();
    render(<Modal {...defaultProps} onClose={onClose} dismissible={false} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    const backdrop = screen.getByRole('dialog');
    fireEvent.pointerDown(backdrop);
    fireEvent.pointerUp(backdrop);
    fireEvent.click(backdrop);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('pins a sheet to the bottom edge on phones', () => {
    render(<Modal {...defaultProps} placement="sheet" />);
    expect(screen.getByRole('dialog').className).toMatch(
      /items-end sm:items-center/
    );
  });
});
