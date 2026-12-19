import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent, act } from '@testing-library/react';
import { AnnotationCanvas } from './AnnotationCanvas';

describe('AnnotationCanvas', () => {
  const defaultProps = {
    paths: [],
    color: '#000000',
    width: 5,
    canvasWidth: 800,
    canvasHeight: 600,
    onPathsChange: vi.fn(),
  };

  it('stops propagation on pointerdown always', () => {
    const { container } = render(<AnnotationCanvas {...defaultProps} />);
    const canvas = container.querySelector('canvas');
    if (!canvas) throw new Error('Canvas not found');

    const event = new PointerEvent('pointerdown', {
      bubbles: true,
      cancelable: true,
    });
    const stopPropagationSpy = vi.spyOn(event, 'stopPropagation');

    fireEvent(canvas, event);

    expect(stopPropagationSpy).toHaveBeenCalled();
  });

  it('stops propagation on pointermove when drawing', () => {
    const { container } = render(<AnnotationCanvas {...defaultProps} />);
    const canvas = container.querySelector('canvas');
    if (!canvas) throw new Error('Canvas not found');

    fireEvent(
      canvas,
      new PointerEvent('pointerdown', { bubbles: true, cancelable: true })
    );

    const moveEvent = new PointerEvent('pointermove', {
      bubbles: true,
      cancelable: true,
    });
    const stopPropagationSpy = vi.spyOn(moveEvent, 'stopPropagation');

    fireEvent(canvas, moveEvent);

    expect(stopPropagationSpy).toHaveBeenCalled();
  });

  it('does NOT stop propagation on pointermove when NOT drawing', () => {
    const { container } = render(<AnnotationCanvas {...defaultProps} />);
    const canvas = container.querySelector('canvas');
    if (!canvas) throw new Error('Canvas not found');

    const moveEvent = new PointerEvent('pointermove', {
      bubbles: true,
      cancelable: true,
    });
    const stopPropagationSpy = vi.spyOn(moveEvent, 'stopPropagation');

    fireEvent(canvas, moveEvent);

    expect(stopPropagationSpy).not.toHaveBeenCalled();
  });

  it('stops propagation on pointerup when drawing', () => {
    const { container } = render(<AnnotationCanvas {...defaultProps} />);
    const canvas = container.querySelector('canvas');
    if (!canvas) throw new Error('Canvas not found');

    fireEvent(
      canvas,
      new PointerEvent('pointerdown', { bubbles: true, cancelable: true })
    );

    const upEvent = new PointerEvent('pointerup', {
      bubbles: true,
      cancelable: true,
    });
    const stopPropagationSpy = vi.spyOn(upEvent, 'stopPropagation');

    fireEvent(canvas, upEvent);

    expect(stopPropagationSpy).toHaveBeenCalled();
  });

  it('does NOT stop propagation on pointerup when NOT drawing', () => {
    const { container } = render(<AnnotationCanvas {...defaultProps} />);
    const canvas = container.querySelector('canvas');
    if (!canvas) throw new Error('Canvas not found');

    const upEvent = new PointerEvent('pointerup', {
      bubbles: true,
      cancelable: true,
    });
    const stopPropagationSpy = vi.spyOn(upEvent, 'stopPropagation');

    fireEvent(canvas, upEvent);

    expect(stopPropagationSpy).not.toHaveBeenCalled();
  });

  it('does NOT call onPathsChange twice when both the canvas handler and window listener fire (no double-commit)', () => {
    const onPathsChange = vi.fn();
    const { container } = render(
      <AnnotationCanvas {...defaultProps} onPathsChange={onPathsChange} />
    );
    const canvas = container.querySelector('canvas');
    if (!canvas) throw new Error('Canvas not found');

    act(() => {
      fireEvent.pointerDown(canvas, {
        pointerId: 1,
        clientX: 10,
        clientY: 10,
        bubbles: true,
      });
    });

    act(() => {
      fireEvent.pointerMove(canvas, {
        pointerId: 1,
        clientX: 20,
        clientY: 20,
        bubbles: true,
      });
    });

    const suppressActWarning = vi
      .spyOn(console, 'error')
      // eslint-disable-next-line @typescript-eslint/no-empty-function
      .mockImplementation(() => {});
    window.dispatchEvent(
      new PointerEvent('pointerup', { bubbles: true, pointerId: 1 })
    );
    suppressActWarning.mockRestore();
    act(() => {
      fireEvent.pointerUp(canvas, { pointerId: 1, bubbles: true });
    });

    expect(onPathsChange).toHaveBeenCalledTimes(1);
  });

  it('does NOT commit an in-progress stroke when pointer leaves the canvas', () => {
    const onPathsChange = vi.fn();
    const { container } = render(
      <AnnotationCanvas {...defaultProps} onPathsChange={onPathsChange} />
    );
    const canvas = container.querySelector('canvas');
    if (!canvas) throw new Error('Canvas not found');

    act(() => {
      fireEvent.pointerDown(canvas, { clientX: 10, clientY: 10 });
    });

    act(() => {
      fireEvent.pointerMove(canvas, { clientX: 20, clientY: 20 });
    });

    act(() => {
      fireEvent.pointerLeave(canvas);
    });

    expect(onPathsChange).not.toHaveBeenCalled();
  });

  it('does NOT reassign canvas width/height on pointer moves that do not change dimensions', () => {
    const fakeCtx = {
      clearRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      lineCap: '',
      lineJoin: '',
      strokeStyle: '',
      fillStyle: '',
      lineWidth: 0,
      canvas: {
        width: defaultProps.canvasWidth,
        height: defaultProps.canvasHeight,
      },
      globalCompositeOperation: '',
    } as unknown as CanvasRenderingContext2D;
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(fakeCtx);

    const { container } = render(<AnnotationCanvas {...defaultProps} />);
    const canvas = container.querySelector('canvas');
    if (!canvas) throw new Error('Canvas not found');

    const widthSetSpy = vi.spyOn(canvas, 'width', 'set');
    const heightSetSpy = vi.spyOn(canvas, 'height', 'set');

    act(() => {
      fireEvent.pointerDown(canvas, { pointerId: 1, clientX: 10, clientY: 10 });
    });
    act(() => {
      fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 11, clientY: 11 });
    });
    act(() => {
      fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 12, clientY: 12 });
    });
    act(() => {
      fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 13, clientY: 13 });
    });

    expect(widthSetSpy).not.toHaveBeenCalled();
    expect(heightSetSpy).not.toHaveBeenCalled();

    getContextSpy.mockRestore();
  });

  it('DOES reassign canvas width/height when canvasWidth/canvasHeight actually change', () => {
    const fakeCtx = {
      clearRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      lineCap: '',
      lineJoin: '',
      strokeStyle: '',
      fillStyle: '',
      lineWidth: 0,
      canvas: {
        width: defaultProps.canvasWidth,
        height: defaultProps.canvasHeight,
      },
      globalCompositeOperation: '',
    } as unknown as CanvasRenderingContext2D;
    const getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(fakeCtx);

    const { container, rerender } = render(
      <AnnotationCanvas {...defaultProps} />
    );
    const canvas = container.querySelector('canvas');
    if (!canvas) throw new Error('Canvas not found');

    const widthSetSpy = vi.spyOn(canvas, 'width', 'set');
    const heightSetSpy = vi.spyOn(canvas, 'height', 'set');

    act(() => {
      rerender(
        <AnnotationCanvas
          {...defaultProps}
          canvasWidth={defaultProps.canvasWidth + 100}
          canvasHeight={defaultProps.canvasHeight + 50}
        />
      );
    });

    expect(widthSetSpy).toHaveBeenCalledWith(defaultProps.canvasWidth + 100);
    expect(heightSetSpy).toHaveBeenCalledWith(defaultProps.canvasHeight + 50);

    getContextSpy.mockRestore();
  });
});
