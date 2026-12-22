import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PromptRichEditor } from '@/components/widgets/QuizWidget/components/PromptRichEditor';
import { tourAttr } from '@/config/tourAnchors';

const execCommand = vi.fn((command: string, _ui?: boolean, html?: string) => {
  const sel = window.getSelection();
  if (command !== 'insertHTML' || !sel || !html) return true;
  const range = sel.getRangeAt(0);
  range.deleteContents();
  range.insertNode(range.createContextualFragment(html));
  sel.collapseToEnd();
  return true;
});

beforeEach(() => {
  Object.assign(document, { execCommand, queryCommandState: () => false });
});

afterEach(() => {
  execCommand.mockClear();
});

const typeAsterisk = (typed: string) => {
  const onChange = vi.fn();
  render(
    <PromptRichEditor
      value=""
      onChange={onChange}
      anchor={tourAttr('writing-editor.prompt')}
    />
  );
  const editor = screen.getByRole('textbox', { name: 'Question prompt' });
  const paragraph = editor.querySelector('p') as HTMLParagraphElement;
  const text = document.createTextNode(typed);
  paragraph.replaceChildren(text);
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
