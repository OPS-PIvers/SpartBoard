import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PromptRichEditor } from '@/components/widgets/QuizWidget/components/PromptRichEditor';
import { tourAttr } from '@/config/tourAnchors';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';

const execCommand = vi.fn((command: string, _ui?: boolean, html?: string) => {
  const sel = window.getSelection();
  if (command !== 'insertHTML' || !sel || !html) return true;
  const range = sel.getRangeAt(0);
  range.deleteContents();
  const fragment = range.createContextualFragment(html);
  const inserted = fragment.lastChild as Node;
  range.insertNode(fragment);
  sel.collapse(inserted, inserted.childNodes.length);
  return true;
});

beforeEach(() => {
  Object.assign(document, { execCommand, queryCommandState: () => false });
});

afterEach(() => {
  execCommand.mockReset();
});

const auth = (on: boolean) =>
  ({
    canAccessFeature: (id: string) => on && id === 'prompt-live-italic',
  }) as unknown as AuthContextType;

const typeAsterisk = (typed: string, { on = true, wrapper = '' } = {}) => {
  const onChange = vi.fn();
  render(
    <AuthContext.Provider value={auth(on)}>
      <PromptRichEditor
        value=""
        onChange={onChange}
        anchor={tourAttr('writing-editor.prompt')}
      />
    </AuthContext.Provider>
  );
  const editor = screen.getByRole('textbox', { name: 'Question prompt' });
  const paragraph = editor.querySelector('p') as HTMLParagraphElement;
  const text = document.createTextNode(typed);
  const holder = wrapper ? document.createElement(wrapper) : null;
  holder?.append(text);
  paragraph.replaceChildren(holder ?? text);
  window.getSelection()?.collapse(text, typed.length);
  fireEvent.input(editor, { inputType: 'insertText', data: '*' });
  return { editor, onChange };
};

describe('PromptRichEditor typed italic', () => {
  it('turns a typed *word* italic and keeps the same saved text', () => {
    const { editor, onChange } = typeAsterisk('say *hi*');
    expect(editor.innerHTML).toBe('<p>say <i>hi</i></p>');
    expect(onChange).toHaveBeenLastCalledWith('say *hi*');
  });

  it('leaves arithmetic as typed', () => {
    const { editor, onChange } = typeAsterisk('2*3*');
    expect(editor.innerHTML).toBe('<p>2*3*</p>');
    expect(onChange).toHaveBeenLastCalledWith('2*3*');
    expect(execCommand).not.toHaveBeenCalled();
  });

  it.each(['b', 'u', 'i'])(
    'leaves a word typed inside <%s> as typed',
    (tag) => {
      const { editor } = typeAsterisk('say *hi*', { wrapper: tag });
      expect(editor.innerHTML).toBe(`<p><${tag}>say *hi*</${tag}></p>`);
      expect(execCommand).not.toHaveBeenCalled();
    }
  );

  it('leaves the asterisks when the preview is off', () => {
    const { editor } = typeAsterisk('say *hi*', { on: false });
    expect(editor.innerHTML).toBe('<p>say *hi*</p>');
  });

  it('undoes the italic when a letter follows the closing asterisk', () => {
    const { editor } = typeAsterisk('*un*');
    const event = new InputEvent('beforeinput', {
      inputType: 'insertText',
      data: 'b',
      cancelable: true,
    });
    editor.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(execCommand.mock.calls.slice(-2)).toEqual([
      ['undo'],
      ['insertText', false, 'b'],
    ]);
  });

  it.each(['*a*', 'say *a*'])(
    'saves %s plus a second asterisk as typed, without converting again',
    (typedSoFar) => {
      const { editor, onChange } = typeAsterisk(typedSoFar);
      const paragraph = editor.querySelector('p') as HTMLParagraphElement;
      execCommand.mockImplementation((command, _ui, typed) => {
        if (command === 'undo') {
          const restored = document.createTextNode(typedSoFar);
          paragraph.replaceChildren(restored);
          window
            .getSelection()
            ?.setBaseAndExtent(
              restored,
              typedSoFar.length - 3,
              restored,
              typedSoFar.length
            );
        }
        if (command === 'insertText') {
          const text = paragraph.firstChild as Text;
          expect(window.getSelection()?.isCollapsed).toBe(true);
          text.appendData(typed ?? '');
          window.getSelection()?.collapse(text, text.length);
          fireEvent.input(editor, { inputType: 'insertText', data: typed });
        }
        return true;
      });
      editor.dispatchEvent(
        new InputEvent('beforeinput', {
          inputType: 'insertText',
          data: '*',
          cancelable: true,
        })
      );
      expect(editor.innerHTML).toBe(`<p>${typedSoFar}*</p>`);
      expect(onChange).toHaveBeenLastCalledWith(`${typedSoFar}*`);
    }
  );

  it('leaves an undo selection alone when the preview is off', () => {
    const { editor } = typeAsterisk('say *hi*', { on: false });
    const text = editor.querySelector('p')?.firstChild as Text;
    window.getSelection()?.setBaseAndExtent(text, 4, text, 8);
    fireEvent.input(editor, { inputType: 'historyUndo' });
    expect(window.getSelection()?.toString()).toBe('*hi*');
  });

  it('keeps the italic when a space follows', () => {
    const { editor } = typeAsterisk('*un*');
    const event = new InputEvent('beforeinput', {
      inputType: 'insertText',
      data: ' ',
      cancelable: true,
    });
    editor.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it('puts the caret after the asterisks when the italic is undone', () => {
    const { editor } = typeAsterisk('2*3*');
    const text = editor.querySelector('p')?.firstChild as Text;
    text.textContent = 'say *hi*';
    window.getSelection()?.setBaseAndExtent(text, 4, text, 8);
    fireEvent.input(editor, { inputType: 'historyUndo' });
    expect(window.getSelection()?.isCollapsed).toBe(true);
    expect(window.getSelection()?.anchorOffset).toBe(8);
  });
});
