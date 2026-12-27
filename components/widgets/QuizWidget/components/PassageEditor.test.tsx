import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { QuizPassage, QuizStimulus } from '@/types';
import { stripPromptFormat } from '@/utils/promptFormat';
import { PassageEditor } from './PassageEditor';

vi.mock('@/hooks/useGoogleDrive', () => ({
  useGoogleDrive: () => ({ driveService: null }),
}));
vi.mock('@/hooks/useGooglePicker', () => ({
  useGooglePicker: () => ({ openPicker: vi.fn() }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn(), showAlert: vi.fn() }),
}));

const Harness: React.FC<{ onSave: (u: Partial<QuizStimulus>) => void }> = ({
  onSave,
}) => {
  const [passage, setPassage] = useState<QuizPassage>({
    blocks: [{ id: 'a', kind: 'paragraph', text: '' }],
  });
  return (
    <PassageEditor
      passage={passage}
      onRemoveStructure={vi.fn()}
      onChange={(u) => {
        onSave(u);
        if (u.passage) setPassage(u.passage);
      }}
    />
  );
};

describe('PassageEditor', () => {
  it('splits a pasted multi-paragraph text into numbered paragraphs', () => {
    const onSave = vi.fn();
    render(<Harness onSave={onSave} />);
    fireEvent.paste(screen.getByRole('textbox', { name: 'Paragraph 1' }), {
      clipboardData: { getData: () => 'First.\n\nSecond.\n\nThird.' },
    });
    expect(screen.getByRole('textbox', { name: 'Paragraph 3' })).toHaveProperty(
      'textContent',
      'Third.'
    );
    expect(onSave).toHaveBeenLastCalledWith(
      expect.objectContaining({ text: 'First.\n\nSecond.\n\nThird.' })
    );
  });

  it('closes and reopens bold when paragraphs are pasted inside it', () => {
    const onSave = vi.fn();
    render(<Harness onSave={onSave} />);
    const box = screen.getByRole('textbox', { name: 'Paragraph 1' });
    box.innerHTML = '<p>Some <b>bold</b> words</p>';
    const text = box.querySelector('b')?.firstChild as Text;
    const range = document.createRange();
    range.setStart(text, 2);
    range.collapse(true);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    fireEvent.paste(box, {
      clipboardData: { getData: () => 'One.\n\nTwo.\n\nThree.' },
    });
    const { passage } = onSave.mock.lastCall?.[0] as { passage: QuizPassage };
    expect(
      passage.blocks.map((b) => (b.kind === 'image' ? '' : b.text))
    ).toEqual(['Some **bo**\u200bOne.', 'Two.', 'Three.\u200b**ld** words']);
    expect(passageFromBlocks(passage)).toEqual([
      'Some boOne.',
      'Two.',
      'Three.ld words',
    ]);
  });

  it('keeps the typing focus so the first click on a row button lands', () => {
    const onSave = vi.fn();
    render(<Harness onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add paragraph' }));
    for (const name of [
      'Move paragraph 2 up',
      'Move paragraph 1 down',
      'Delete paragraph 2',
      'Add paragraph',
      'Add subheading',
    ])
      expect(fireEvent.mouseDown(screen.getByRole('button', { name }))).toBe(
        false
      );
  });
});

const passageFromBlocks = (passage: QuizPassage) =>
  passage.blocks.map((b) =>
    b.kind === 'image' ? '' : stripPromptFormat(b.text)
  );
