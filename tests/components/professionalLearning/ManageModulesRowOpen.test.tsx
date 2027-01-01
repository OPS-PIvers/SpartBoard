import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ManageModules } from '@/components/professionalLearning/manage/ManageModules';
import { newModule } from '@/config/professionalLearningModules';

vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn() }),
}));
vi.mock('@/components/professionalLearning/useLearningConfig', () => ({
  useLearningConfig: () => ({ config: null }),
}));
vi.mock('@/components/professionalLearning/useModules', () => ({
  useModules: () => ({
    modules: [
      {
        ...newModule('m1', 'a@orono.k12.mn.us', 'A', 1),
        title: 'Data privacy',
        status: 'published',
      },
    ],
    paths: [],
    error: null,
  }),
}));
vi.mock('@/components/professionalLearning/data/learningModules', () => ({
  deleteModule: vi.fn(),
}));

describe('ManageModules row open', () => {
  it('opens the editor from the row and Report keeps its own action', () => {
    const setView = vi.fn();
    render(
      <ManageModules
        role="manager"
        show="module"
        view={null}
        setView={setView}
      />
    );
    const open = screen.getByRole('button', { name: /^Data privacy/ });
    expect(open.className).toContain('after:inset-0');
    fireEvent.click(open);
    expect(setView).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'edit' })
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Report for Data privacy' })
    );
    expect(setView).toHaveBeenLastCalledWith(
      expect.objectContaining({ kind: 'report' })
    );
  });
});
