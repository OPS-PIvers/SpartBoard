import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { NeedDoPutThenConfig } from '@/types';
import { renderOnBoard } from '@/tests/testHelpers/faceEditBoard';
import { NeedDoPutThenRedesign } from './RedesignedWidget';

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    canAccessFeature: () => true,
    selectedBuildings: [],
    featurePermissions: [],
    customMaterials: [],
  }),
}));

describe('Need / Do / Put / Then column title', () => {
  it('stays empty while being retyped and returns to the default on blur', () => {
    const board = renderOnBoard<NeedDoPutThenConfig>(NeedDoPutThenRedesign, {
      type: 'need-do-put-then',
      config: { doItems: ['Read'], sections: { need: { title: 'N' } } },
    });
    const input = screen.getByDisplayValue('N');
    fireEvent.change(input, { target: { value: '' } });
    expect(input).toHaveValue('');
    fireEvent.blur(input);
    expect(input).toHaveValue('Need');
    expect(board.config().sections?.need?.title).toBeUndefined();
  });

  it.each([
    ['Escape', () => fireEvent.keyDown(window, { key: 'Escape' })],
    ['a press outside', () => fireEvent.pointerDown(document.body)],
  ])('drops a blank title when the menu closes by %s', (_, close) => {
    const board = renderOnBoard<NeedDoPutThenConfig>(NeedDoPutThenRedesign, {
      type: 'need-do-put-then',
      config: { doItems: ['Read'], sections: { need: { title: 'N' } } },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Edit N column' }));
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: '' },
    });
    expect(board.config().sections?.need?.title).toBe('');
    close();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(board.config().sections?.need?.title).toBeUndefined();
  });
});
