import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type React from 'react';
import { ModuleAssignments } from '@/components/professionalLearning/manage/ModuleAssignments';

const mocks = vi.hoisted(() => ({
  add: vi.fn(() => Promise.resolve()),
  watch: vi.fn((_m: unknown, onChange: (list: unknown[]) => void) => {
    onChange([
      {
        id: 'a1',
        moduleId: 'm1',
        ownerEmail: 'o@x.org',
        positionIds: [],
        buildingIds: [],
        emails: ['pat@x.org'],
        dueAt: null,
        createdAt: 1,
        repeat: { kind: 'after', months: 24 },
      },
    ]);
    return () => undefined;
  }),
}));
vi.mock('@/components/professionalLearning/data/learningDelivery', () => ({
  addAssignment: mocks.add,
  removeAssignment: vi.fn(),
  watchModuleAssignments: mocks.watch,
}));
vi.mock('@/components/common/StaffEmailInput', () => ({
  StaffEmailInput: ({
    value,
    onValueChange,
    onKeyDown,
    'aria-label': label,
  }: {
    value: string;
    onValueChange: (v: string) => void;
    onKeyDown: React.KeyboardEventHandler<HTMLInputElement>;
    'aria-label': string;
  }) => (
    <input
      aria-label={label}
      value={value}
      onChange={(e) => onValueChange(e.target.value)}
      onKeyDown={onKeyDown}
    />
  ),
}));

const module = { id: 'm1', ownerEmail: 'o@x.org', title: 'Mandated reporting' };
const config = { positions: [], tags: [] };

const addPat = () => {
  const box = screen.getByLabelText('Add a person by email');
  fireEvent.change(box, { target: { value: 'pat@x.org' } });
  fireEvent.keyDown(box, { key: 'Enter' });
};

describe('ModuleAssignments repeats', () => {
  it('lists a repeat rule and saves a yearly one', async () => {
    render(
      <ModuleAssignments module={module} config={config} onClose={vi.fn()} />
    );
    expect(
      screen.getByText(
        'pat@x.org · No due date · Repeats 2 years after finishing'
      )
    ).toBeTruthy();
    addPat();
    fireEvent.change(screen.getByRole('combobox', { name: 'Repeat' }), {
      target: { value: 'yearly' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    expect(
      await screen.findByText('Select the date it reopens each year.')
    ).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Reopens on'), {
      target: { value: '2026-08-15' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(mocks.add).toHaveBeenCalled());
    expect(mocks.add).toHaveBeenCalledWith(
      expect.objectContaining({
        emails: ['pat@x.org'],
        repeat: { kind: 'yearly', month: 8, day: 15 },
      })
    );
  });

  it('has no repeat for a path', () => {
    render(
      <ModuleAssignments
        module={module}
        kind="path"
        config={config}
        onClose={vi.fn()}
      />
    );
    expect(screen.queryByRole('combobox', { name: 'Repeat' })).toBeNull();
  });
});
