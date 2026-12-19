import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { BuildingsView } from '@/components/admin/Organization/views/BuildingsView';
import type { BuildingRecord } from '@/components/admin/Organization/types';

describe('BuildingsView — Add building grades default', () => {
  it('defaults saved grades to the selected Type, not a hardcoded K-5', () => {
    const onAdd = vi.fn();
    render(
      <BuildingsView
        buildings={[]}
        actorRole="super_admin"
        actorBuildingIds={[]}
        onAdd={onAdd}
        onUpdate={vi.fn()}
        onRemove={vi.fn()}
      />
    );

    fireEvent.click(
      screen.getAllByRole('button', { name: /add building/i })[0]
    );

    const dialog = screen.getByRole('dialog');
    fireEvent.change(
      within(dialog).getByPlaceholderText('Orono Middle School'),
      {
        target: { value: 'Orono High School' },
      }
    );
    fireEvent.change(within(dialog).getByRole('combobox'), {
      target: { value: 'high' },
    });

    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Add building' })
    );

    expect(onAdd).toHaveBeenCalledTimes(1);
    const record = onAdd.mock.calls[0][0] as Partial<BuildingRecord>;
    expect(record.grades).toBe('9-12');
  });

  it('defaults "Other"-type buildings to K-12, not an empty string', () => {
    const onAdd = vi.fn();
    render(
      <BuildingsView
        buildings={[]}
        actorRole="super_admin"
        actorBuildingIds={[]}
        onAdd={onAdd}
        onUpdate={vi.fn()}
        onRemove={vi.fn()}
      />
    );

    fireEvent.click(
      screen.getAllByRole('button', { name: /add building/i })[0]
    );

    const dialog = screen.getByRole('dialog');
    fireEvent.change(
      within(dialog).getByPlaceholderText('Orono Middle School'),
      {
        target: { value: 'Orono Community Education' },
      }
    );
    fireEvent.change(within(dialog).getByRole('combobox'), {
      target: { value: 'other' },
    });

    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Add building' })
    );

    expect(onAdd).toHaveBeenCalledTimes(1);
    const record = onAdd.mock.calls[0][0] as Partial<BuildingRecord>;
    expect(record.grades).toBe('K-12');
    expect(record.grades).not.toBe('');
  });
});

describe('BuildingsView — Edit building grades default', () => {
  const openEditModal = (building: BuildingRecord, onUpdate: () => void) => {
    render(
      <BuildingsView
        buildings={[building]}
        actorRole="super_admin"
        actorBuildingIds={[]}
        onAdd={vi.fn()}
        onUpdate={onUpdate}
        onRemove={vi.fn()}
      />
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Row actions' })[0]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    return screen.getByRole('dialog');
  };

  const buildingWithGrades = (grades: string): BuildingRecord => ({
    id: 'b1',
    orgId: 'org1',
    name: 'Orono High School',
    type: 'high',
    address: '685 Old Crystal Bay Rd N',
    grades,
    users: 0,
    adminEmails: [],
  });

  it('backfills a stored empty grades string from the building Type on save', () => {
    const onUpdate = vi.fn();
    const dialog = openEditModal(buildingWithGrades(''), onUpdate);

    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Save changes' })
    );

    expect(onUpdate).toHaveBeenCalledTimes(1);
    const record = onUpdate.mock.calls[0][1] as Partial<BuildingRecord>;
    expect(record.grades).toBe('9-12');
  });

  it('backfills from the Type when an admin clears the grades field', () => {
    const onUpdate = vi.fn();
    const dialog = openEditModal(buildingWithGrades('9-12'), onUpdate);

    fireEvent.change(within(dialog).getByDisplayValue('9-12'), {
      target: { value: '   ' },
    });
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Save changes' })
    );

    expect(onUpdate).toHaveBeenCalledTimes(1);
    const record = onUpdate.mock.calls[0][1] as Partial<BuildingRecord>;
    expect(record.grades).toBe('9-12');
  });

  it('preserves a manually entered grades value on save', () => {
    const onUpdate = vi.fn();
    const dialog = openEditModal(buildingWithGrades('9-12'), onUpdate);

    fireEvent.change(within(dialog).getByDisplayValue('9-12'), {
      target: { value: '10-12' },
    });
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Save changes' })
    );

    expect(onUpdate).toHaveBeenCalledTimes(1);
    const record = onUpdate.mock.calls[0][1] as Partial<BuildingRecord>;
    expect(record.grades).toBe('10-12');
  });
});
