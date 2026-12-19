import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import type { GlobalFeaturePermission } from '@/types';
import { AccessFeatureRow } from './AccessFeatureRow';

vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { email: 'admin@test.com' } }),
}));

const permission: GlobalFeaturePermission = {
  featureId: 'personal-spotify',
  accessLevel: 'public',
  betaUsers: [],
  enabled: true,
};

describe('AccessFeatureRow tab order', () => {
  it('reaches controls in the wide visual order: name, lead, switch, level, save', () => {
    render(
      <AccessFeatureRow
        featureId="personal-spotify"
        permission={permission}
        isSaved
        isSaving={false}
        hasUnsaved
        onUpdate={vi.fn()}
        onSave={vi.fn()}
        showMessage={vi.fn()}
        lead={<button type="button">Lead action</button>}
      />
    );
    const row = screen.getByTestId('access-row-personal-spotify');
    const tabbable = Array.from(
      row.querySelectorAll<HTMLElement>('button, [role="switch"]')
    ).filter((el) => el.tabIndex >= 0);
    const names = tabbable.map(
      (el) => el.getAttribute('aria-label') ?? el.textContent ?? ''
    );
    const at = (needle: string) =>
      names.findIndex((n) => n.toLowerCase().includes(needle));
    const lead = at('lead action');
    const toggle = at('enabled');
    const level = tabbable.findIndex(
      (el) => el.getAttribute('role') === 'radio'
    );
    const save = at('save');
    expect(lead).toBeGreaterThan(0);
    expect(toggle).toBeGreaterThan(lead);
    expect(level).toBeGreaterThan(toggle);
    expect(save).toBeGreaterThan(level);
  });
});
