import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { QuizPassage, QuizStimulus } from '@/types';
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
});
