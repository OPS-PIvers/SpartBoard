import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { StatementsEditor } from '@/components/professionalLearning/manage/StatementsEditor';
import { MAX_STATEMENTS } from '@/functions/src/shared/learningFeedback';

const statements = [
  { id: 's1', text: 'Useful' },
  { id: 's2', text: 'Good pace' },
];

describe('StatementsEditor', () => {
  it('edits, adds and removes statements without changing the other ids', () => {
    const onChange = vi.fn();
    render(
      <StatementsEditor
        partKey="1"
        statements={statements}
        onChange={onChange}
      />
    );
    fireEvent.change(screen.getByLabelText('Statement 2'), {
      target: { value: 'Right pace' },
    });
    expect(onChange).toHaveBeenLastCalledWith([
      statements[0],
      { id: 's2', text: 'Right pace' },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Add statement' }));
    const added = onChange.mock.lastCall?.[0] as typeof statements;
    expect(added.slice(0, 2)).toEqual(statements);
    expect(added[2].text).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Remove statement 1' }));
    expect(onChange).toHaveBeenLastCalledWith([statements[1]]);
  });

  it('keeps the last statement and stops at the limit', () => {
    const { rerender } = render(
      <StatementsEditor
        partKey="1"
        statements={[statements[0]]}
        onChange={vi.fn()}
      />
    );
    expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
    rerender(
      <StatementsEditor
        partKey="1"
        statements={Array.from({ length: MAX_STATEMENTS }, (_, i) => ({
          id: `s${i}`,
          text: '',
        }))}
        onChange={vi.fn()}
      />
    );
    expect(screen.queryByRole('button', { name: 'Add statement' })).toBeNull();
  });
});
