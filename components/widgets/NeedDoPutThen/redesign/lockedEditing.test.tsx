import { screen } from '@testing-library/react';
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

const controls = (isLocked: boolean) => {
  renderOnBoard<NeedDoPutThenConfig>(NeedDoPutThenRedesign, {
    type: 'need-do-put-then',
    config: { doItems: ['Read'] },
    isLocked,
  });
  return screen.queryAllByRole('button').length;
};

describe('Need / Do / Put / Then on a locked widget', () => {
  it('shows edit controls when it is not locked', () => {
    expect(controls(false)).toBeGreaterThan(0);
  });

  it('shows none when it is locked', () => {
    expect(controls(true)).toBe(0);
  });
});
