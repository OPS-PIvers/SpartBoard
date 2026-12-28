import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LearningTargetsManager } from '@/components/plc/settings/LearningTargetsManager';
import type { LearningTargetList } from '@/types';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? _k,
  }),
}));
vi.mock('@/hooks/useSubjects', () => ({
  useSubjects: () => ({ active: [], byId: new Map() }),
}));

const list = {
  targets: [
    { id: 't1', label: 'Add fractions' },
    { id: 't2', label: 'Old target', archived: true },
  ],
} as unknown as LearningTargetList;

describe('LearningTargetsManager tour anchors', () => {
  it('tags the archive and restore buttons with their own anchors', () => {
    render(
      <LearningTargetsManager
        list={list}
        onSave={vi.fn()}
        canEdit
        showMasteryCutoffs={false}
      />
    );
    expect(
      screen
        .getByRole('button', { name: 'Archive target' })
        .getAttribute('data-tour')
    ).toBe('plc-settings.target-archive');
    fireEvent.click(screen.getByRole('button', { name: /Archived/ }));
    expect(
      screen
        .getByRole('button', { name: 'Restore target' })
        .getAttribute('data-tour')
    ).toBe('plc-settings.target-restore');
  });
});
