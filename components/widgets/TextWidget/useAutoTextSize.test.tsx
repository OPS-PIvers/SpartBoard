import { useRef } from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAutoTextSize } from './useAutoTextSize';

const LINE_HEIGHT = 1.5;
let boxHeight = 300;
let lineHeight = LINE_HEIGHT;

const Note = ({
  enabled = true,
  fontClass,
}: {
  enabled?: boolean;
  fontClass?: string;
}) => {
  const editorRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const size = useAutoTextSize(enabled, editorRef, boxRef, fontClass);
  return (
    <div ref={boxRef}>
      <div ref={editorRef} data-testid="editor" />
      <output>{size}</output>
    </div>
  );
};

describe('useAutoTextSize', () => {
  beforeEach(() => {
    boxHeight = 300;
    lineHeight = LINE_HEIGHT;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(400);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(
      () => boxHeight
    );
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(
      function (this: HTMLElement) {
        const lines = Math.max(1, this.children.length);
        return parseFloat(this.style.fontSize) * lineHeight * lines;
      }
    );
  });
  afterEach(() => vi.restoreAllMocks());

  it('shrinks as lines are added and grows back when they go', async () => {
    render(<Note />);
    expect(screen.getByRole('status')).toHaveTextContent('60');
    const editor = screen.getByTestId('editor');
    await act(async () => {
      editor.innerHTML = '<div>x</div>'.repeat(10);
      await Promise.resolve();
    });
    expect(screen.getByRole('status')).toHaveTextContent('20');
    expect(editor.style.fontSize).toBe('20px');
    await act(async () => {
      editor.innerHTML = '<div>x</div>';
      await Promise.resolve();
    });
    expect(screen.getByRole('status')).toHaveTextContent('60');
  });

  it('fits again when the font changes', () => {
    const { rerender } = render(<Note fontClass="font-sans" />);
    expect(screen.getByRole('status')).toHaveTextContent('60');
    lineHeight = 10;
    rerender(<Note fontClass="font-handwritten" />);
    expect(screen.getByRole('status')).toHaveTextContent('30');
  });

  it('counts the lines a long word breaks onto', () => {
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(5000);
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(
      function (this: HTMLElement) {
        const lines = this.style.overflowWrap === 'break-word' ? 10 : 1;
        return parseFloat(this.style.fontSize) * LINE_HEIGHT * lines;
      }
    );
    render(<Note />);
    expect(screen.getByRole('status')).toHaveTextContent('20');
  });

  it('leaves a note with a picked size alone', () => {
    render(<Note enabled={false} />);
    expect(screen.getByTestId('editor').style.fontSize).toBe('');
  });
});
