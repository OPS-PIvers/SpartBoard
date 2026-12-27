import { describe, it, expect, vi } from 'vitest';
import React, { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom/vitest';
import {
  CategorizeEditor,
  type CategorizeFields,
} from '@/components/widgets/QuizWidget/components/CategorizeEditor';

const start: CategorizeFields = {
  categories: ['Literal', 'Figurative'],
  correctAnswer: 'The dog ran.:Literal|A zoo.:Figurative|under the tree:',
};

const Harness: React.FC<{ onSave: (next: CategorizeFields) => void }> = ({
  onSave,
}) => {
  const [value, setValue] = useState(start);
  return (
    <CategorizeEditor
      question={value}
      onChange={(next) => {
        setValue(next);
        onSave(next);
      }}
    />
  );
};

describe('CategorizeEditor', () => {
  it('keeps the key in step with renames, new cards and removed categories', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn<(next: CategorizeFields) => void>();
    render(<Harness onSave={onSave} />);
    const last = () => onSave.mock.calls.at(-1)?.[0];

    const name = screen.getByRole('textbox', { name: 'Category 1 name' });
    await user.clear(name);
    await user.type(name, 'Plain|');
    expect(last()?.categories).toEqual(['Plain｜', 'Figurative']);
    expect(last()?.correctAnswer).toBe(
      'The dog ran.:Plain｜|A zoo.:Figurative|under the tree:'
    );

    await user.click(screen.getByRole('button', { name: 'Add category' }));
    expect(last()?.categories).toHaveLength(3);
    await user.type(screen.getByRole('textbox', { name: 'Card 3' }), 'a:b|c');
    expect(last()?.correctAnswer).toContain('a：b｜c:Category 1');

    await user.click(screen.getByRole('button', { name: 'Remove category 3' }));
    expect(last()?.categories).toEqual(['Plain｜', 'Figurative']);
    expect(last()?.correctAnswer).toBe(
      'The dog ran.:Plain｜|A zoo.:Figurative|under the tree:|a：b｜c:'
    );
  });

  it('warns about repeated category names and cards', async () => {
    const user = userEvent.setup();
    render(<Harness onSave={vi.fn()} />);
    const name = screen.getByRole('textbox', { name: 'Category 2 name' });
    await user.clear(name);
    await user.type(name, 'literal');
    expect(
      screen.getByText('Two categories share a name.')
    ).toBeInTheDocument();
  });
});

describe('CategorizeEditor category names', () => {
  it('adds the first unused name and keeps each card in one column', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn<(next: CategorizeFields) => void>();
    render(
      <CategorizeEditor
        question={{
          categories: ['Category 3', 'Other'],
          correctAnswer: 'a:Other',
        }}
        onChange={onSave}
      />
    );
    await user.click(screen.getByRole('button', { name: 'Add category' }));
    await user.click(screen.getByRole('button', { name: 'Add category' }));
    expect(onSave.mock.lastCall?.[0].categories).toEqual([
      'Category 3',
      'Other',
      'Category 1',
      'Category 2',
    ]);
  });

  it('shows a card once when two categories share a name', () => {
    render(
      <CategorizeEditor
        question={{ categories: ['Same', 'Same'], correctAnswer: 'a:Same' }}
        onChange={vi.fn()}
      />
    );
    expect(screen.getAllByDisplayValue('a')).toHaveLength(1);
  });
});
