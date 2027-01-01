import { createRef } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  WrittenResponseEditor,
  type WrittenResponseEditorHandle,
} from '@/components/quiz/WrittenResponseEditor';

Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

const editor = () => screen.getByRole('textbox', { name: /your response/i });
const heading = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Heading' }));
const undoKey = () => fireEvent.keyDown(editor(), { key: 'z', ctrlKey: true });

describe('undo in the Writing editor', () => {
  beforeEach(() => {
    document.execCommand = vi.fn();
  });

  const props = { questionKey: 'a', headingsAndIndent: true };

  it('does nothing once the writing is locked', () => {
    const onChange = vi.fn();
    const ui = (disabled: boolean) => (
      <WrittenResponseEditor
        {...props}
        value="<p>one</p>"
        onChange={onChange}
        disabled={disabled}
      />
    );
    const { rerender } = render(ui(false));
    heading();
    rerender(ui(true));
    onChange.mockClear();
    undoKey();
    expect(editor().innerHTML).toBe('<h2>one</h2>');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('never brings back the writing of another question key', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <WrittenResponseEditor
        {...props}
        value="<p>one</p>"
        onChange={onChange}
      />
    );
    heading();
    rerender(
      <WrittenResponseEditor
        {...props}
        questionKey="b"
        value="<p>other</p>"
        onChange={onChange}
      />
    );
    undoKey();
    expect(editor().innerHTML).toBe('<p>other</p>');
  });

  it('answers the undo and redo of a browser menu', () => {
    render(
      <WrittenResponseEditor {...props} value="<p>one</p>" onChange={vi.fn()} />
    );
    heading();
    const menu = (inputType: string) => {
      const e = new InputEvent('beforeinput', {
        inputType,
        bubbles: true,
        cancelable: true,
      });
      act(() => void editor().dispatchEvent(e));
      expect(e.defaultPrevented).toBe(true);
    };
    menu('historyUndo');
    expect(editor().innerHTML).toBe('<p>one</p>');
    menu('historyRedo');
    expect(editor().innerHTML).toBe('<h2>one</h2>');
  });

  it('undoes added writing and redraws its equation locked', () => {
    const ref = createRef<WrittenResponseEditorHandle>();
    const onChange = vi.fn();
    render(
      <WrittenResponseEditor
        {...props}
        ref={ref}
        mathEnabled
        value="<p>one</p>"
        onChange={onChange}
      />
    );
    act(() =>
      ref.current?.appendResponse('<p>so <span data-math="x^2">x2</span></p>')
    );
    undoKey();
    expect(onChange).toHaveBeenLastCalledWith('<p>one</p>');
    fireEvent.keyDown(editor(), { key: 'y', ctrlKey: true });
    const chip = editor().querySelector('[data-math]');
    expect(chip?.getAttribute('contenteditable')).toBe('false');
    expect(onChange).toHaveBeenLastCalledWith(
      '<p>one</p><p>so <span data-math="x^2">x2</span></p>'
    );
  });

  const compose = (word: string) => {
    for (let i = 1; i <= word.length; i++) {
      const data = word.slice(0, i);
      const event = { inputType: 'insertCompositionText', data };
      const init = { ...event, isComposing: true, bubbles: true };
      act(() => {
        editor().dispatchEvent(new InputEvent('beforeinput', init));
        editor().innerHTML = `<p>${data}</p>`;
        document
          .getSelection()
          ?.collapse(editor().firstChild?.firstChild ?? null, i);
        editor().dispatchEvent(new InputEvent('input', init));
      });
    }
  };

  it('undoes a composed word in one step, back to what it replaced', () => {
    render(
      <WrittenResponseEditor {...props} value="<p>one</p>" onChange={vi.fn()} />
    );
    fireEvent.compositionStart(editor());
    compose('hello');
    fireEvent.compositionEnd(editor());
    undoKey();
    expect(editor().innerHTML).toBe('<p>one</p>');
  });

  it('keeps each word apart when a composition never says it ended', () => {
    render(
      <WrittenResponseEditor {...props} value="<p>one</p>" onChange={vi.fn()} />
    );
    fireEvent.compositionStart(editor());
    compose('first');
    fireEvent.blur(editor());
    heading();
    fireEvent.compositionStart(editor());
    compose('next');
    undoKey();
    expect(editor().innerHTML).toBe('<h2>first</h2>');
    undoKey();
    expect(editor().innerHTML).toBe('<p>first</p>');
    undoKey();
    expect(editor().innerHTML).toBe('<p>one</p>');
  });
});
