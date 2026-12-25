import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { RolesView } from '@/components/admin/Organization/views/RolesView';
import type { RoleRecord } from '@/types/organization';

const role = (id: string, name: string, system: boolean): RoleRecord => ({
  id,
  name,
  blurb: '',
  color: 'emerald',
  system,
  perms: {} as RoleRecord['perms'],
});

describe('RolesView cloning', () => {
  it('gives a clone an id no saved role already uses', () => {
    const onSave = vi.fn<(roles: RoleRecord[]) => void>();
    render(
      <RolesView
        roles={[
          role('teacher', 'Teacher', true),
          role('teacher_copy_1', 'Coach', false),
        ]}
        onSave={onSave}
        onReset={vi.fn()}
      />
    );
    fireEvent.click(screen.getAllByText(/Clone to customize/)[0]);
    fireEvent.click(screen.getByRole('button', { name: /save/i }));
    const ids = onSave.mock.calls[0][0].map((r) => r.id);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
  });
});
