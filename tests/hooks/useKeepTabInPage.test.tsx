import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useKeepTabInPage } from '@/hooks/useKeepTabInPage';

const Page = ({ on, held = false }: { on: boolean; held?: boolean }) => {
  useKeepTabInPage(on);
  return (
    <>
      <p>Top text</p>
      <button>First</button>
      <p>Question text</p>
      <button>Middle</button>
      <textarea
        aria-label="Last"
        onKeyDown={(e) => {
          if (held) e.preventDefault();
        }}
      />
      <p>Bottom text</p>
    </>
  );
};

const tab = (el: Element, shiftKey = false) =>
  !fireEvent.keyDown(el, { key: 'Tab', shiftKey });

describe('useKeepTabInPage', () => {
  it('goes from the last control to the first', () => {
    render(<Page on />);
    const last = screen.getByLabelText('Last');
    last.focus();
    expect(tab(last)).toBe(true);
    expect(screen.getByText('First')).toHaveFocus();
  });

  it('goes from the first control back to the last', () => {
    render(<Page on />);
    const first = screen.getByText('First');
    first.focus();
    expect(tab(first, true)).toBe(true);
    expect(screen.getByLabelText('Last')).toHaveFocus();
  });

  it('goes to the last control on Shift+Tab when nothing is focused', () => {
    render(<Page on />);
    expect(tab(document.body, true)).toBe(true);
    expect(screen.getByLabelText('Last')).toHaveFocus();
  });

  it('lets Shift+Tab go to the control before the text just clicked', () => {
    render(<Page on />);
    fireEvent.pointerDown(screen.getByText('Question text'));
    expect(tab(document.body, true)).toBe(false);
  });

  it('wraps from text clicked past the last control or before the first', () => {
    render(<Page on />);
    fireEvent.pointerDown(screen.getByText('Bottom text'));
    expect(tab(document.body)).toBe(true);
    expect(screen.getByText('First')).toHaveFocus();
    screen.getByText('First').blur();
    fireEvent.pointerDown(screen.getByText('Top text'));
    expect(tab(document.body, true)).toBe(true);
    expect(screen.getByLabelText('Last')).toHaveFocus();
  });

  it('leaves Tab to the browser between controls', () => {
    render(<Page on />);
    const middle = screen.getByText('Middle');
    middle.focus();
    expect(tab(middle)).toBe(false);
    expect(middle).toHaveFocus();
  });

  it('does nothing when it is off', () => {
    render(<Page on={false} />);
    const last = screen.getByLabelText('Last');
    last.focus();
    expect(tab(last)).toBe(false);
    expect(last).toHaveFocus();
  });

  it('keeps out of the way when the control uses Tab itself', () => {
    render(<Page on held />);
    const last = screen.getByLabelText('Last');
    last.focus();
    tab(last);
    expect(last).toHaveFocus();
  });
});
