import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CommentBank, CommentBankItem } from '@/types';
import { CommentBankContext } from '@/hooks/useCommentBank';
import {
  CommentBankInsert,
  CommentBankPicker,
  SaveToBankButton,
} from './CommentBankControls';

const BANK: CommentBank = {
  groups: [{ id: 'g1', name: 'Conventions' }],
  items: [
    { id: 'a', name: 'Great work', text: 'Great work here!', color: 'green' },
    { id: 'b', name: 'See me', text: 'Come see me.' },
    ...['Run-on', 'Fragment', 'Comma splice', 'Spelling'].map((name, i) => ({
      id: `c${i}`,
      name,
      text: `${name} text`,
      color: 'pink' as const,
      groupId: 'g1',
    })),
  ],
};

const withBank = (ui: React.ReactNode, bank = BANK) => {
  let current = bank;
  const update = vi.fn((edit: (b: CommentBank) => CommentBank) => {
    current = edit(current);
  });
  const utils = render(
    <CommentBankContext value={{ bank, loading: false, update }}>
      {ui}
    </CommentBankContext>
  );
  return { ...utils, update, saved: () => current };
};

describe('SaveToBankButton', () => {
  it('saves the highlight color with the comment', () => {
    const onSaved = vi.fn();
    const { saved } = withBank(
      <SaveToBankButton text="Cite the page." color="blue" onSaved={onSaved} />
    );
    fireEvent.click(screen.getByText('Save note to Comment bank'));
    fireEvent.click(screen.getByText('Save'));
    const item = saved().items.at(-1);
    expect(item).toMatchObject({ text: 'Cite the page.', color: 'blue' });
    expect(onSaved).toHaveBeenCalledWith(item);
  });
});

describe('CommentBankPicker', () => {
  it('lists each comment with its color and toggles it', () => {
    const onToggle = vi.fn<(item: CommentBankItem) => void>();
    withBank(<CommentBankPicker value={undefined} onToggle={onToggle} />);
    fireEvent.click(screen.getByRole('button', { name: 'Comment bank' }));
    const row = screen.getByRole('menuitemcheckbox', { name: /Great work/ });
    expect(row.querySelector('.bg-emerald-300')).not.toBeNull();
    fireEvent.click(row);
    expect(onToggle).toHaveBeenCalledWith(BANK.items[0]);
  });

  it('searches comment text and picks the first match on Enter', () => {
    const onToggle = vi.fn<(item: CommentBankItem) => void>();
    withBank(<CommentBankPicker value={undefined} onToggle={onToggle} />);
    fireEvent.click(screen.getByRole('button', { name: 'Comment bank' }));
    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'come see' } });
    expect(screen.getAllByRole('menuitemcheckbox')).toHaveLength(1);
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(onToggle).toHaveBeenCalledWith(BANK.items[1]);
  });

  it('shows picked comments with their colors on the button', () => {
    withBank(
      <CommentBankPicker
        value={[{ itemId: 'a', name: 'Great work' }]}
        onToggle={vi.fn()}
      />
    );
    const button = screen.getByRole('button', { name: 'Comment bank' });
    expect(button.textContent).toContain('Great work');
    expect(button.querySelector('.bg-emerald-300')).not.toBeNull();
  });
});

describe('editing from the picker', () => {
  const openEditor = (name: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Comment bank' }));
    fireEvent.click(screen.getByRole('button', { name: `Edit ${name}` }));
  };

  it("changes a comment's color and name in the bank", () => {
    const { saved } = withBank(
      <CommentBankPicker value={undefined} onToggle={vi.fn()} />
    );
    openEditor('See me');
    fireEvent.click(screen.getByRole('button', { name: 'Blue' }));
    const name = screen.getByLabelText('Name');
    fireEvent.change(name, { target: { value: 'Talk to me' } });
    fireEvent.blur(name);
    expect(saved().items.find((it) => it.id === 'b')).toMatchObject({
      name: 'Talk to me',
      color: 'blue',
    });
  });

  it('deletes a comment from the bank', () => {
    const { saved } = withBank(
      <CommentBankPicker value={undefined} onToggle={vi.fn()} />
    );
    openEditor('Spelling');
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(saved().items.some((it) => it.name === 'Spelling')).toBe(false);
  });
});

describe('CommentBankInsert', () => {
  it('inserts the picked comment text', () => {
    const onInsert = vi.fn();
    withBank(<CommentBankInsert onInsert={onInsert} />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Insert from Comment bank' })
    );
    fireEvent.click(screen.getByRole('menuitem', { name: /Spelling/ }));
    expect(onInsert).toHaveBeenCalledWith('Spelling text');
  });
});
