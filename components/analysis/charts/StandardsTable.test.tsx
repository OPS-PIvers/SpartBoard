import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_PROFICIENCY_SCALE } from '@/functions/src/shared/gradebookCore';
import { StandardsTable } from './StandardsTable';

describe('StandardsTable', () => {
  it('prints each standard as plain text, because Chrome never repeats a button in a table heading', () => {
    render(
      <StandardsTable
        scale={DEFAULT_PROFICIENCY_SCALE}
        targets={[{ id: 't1', code: 'RL.1', label: 'Cite evidence' }]}
        students={[{ uid: 'u1', name: 'Aguilar, Sofia' }]}
        value={() => 80}
        onSelectTarget={vi.fn()}
      />
    );
    const button = screen.getByRole('button', { name: 'RL.1' });
    expect(button).toHaveClass('print:hidden');
    const printed = screen
      .getAllByText('RL.1')
      .find((el) => !el.closest('button'));
    expect(printed).toHaveClass('hidden', 'print:inline');
  });
});
