import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import type { GlobalFeaturePermission } from '@/types';
import { AccessFeatureRow } from './AccessFeatureRow';
import { isReadyToGraduate, previewStatus, usageSuffix } from './previewStatus';

vi.mock('@/config/firebase', () => ({ db: {}, isAuthBypass: false }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ user: { email: 'admin@test.com' } }),
}));

const base: GlobalFeaturePermission = {
  featureId: 'personal-spotify',
  accessLevel: 'public',
  betaUsers: [],
  enabled: true,
};

const renderRow = (
  over: Partial<GlobalFeaturePermission>,
  allowOptIn = true
) => {
  const onUpdate = vi.fn();
  render(
    <AccessFeatureRow
      featureId="personal-spotify"
      permission={{ ...base, ...over }}
      isSaved
      isSaving={false}
      hasUnsaved={false}
      onUpdate={onUpdate}
      onSave={vi.fn()}
      showMessage={vi.fn()}
      allowOptIn={allowOptIn}
    />
  );
  fireEvent.click(
    document.querySelector(
      '[aria-controls="access-row-personal-spotify"]'
    ) as Element
  );
  return onUpdate;
};

describe('AccessFeatureRow rollout', () => {
  it('sets the rollout percent on a Public row', () => {
    const onUpdate = renderRow({});
    const all = screen.getByRole('radio', { name: 'All' });
    expect(all).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByText('Beta Users')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: '25%' }));
    expect(onUpdate).toHaveBeenCalledWith({ rolloutPercent: 25 });
  });

  it('shows the chip and the Beta Users list while rolling out', () => {
    renderRow({ rolloutPercent: 10 });
    expect(screen.getByText('10% of teachers')).toBeInTheDocument();
    expect(screen.getByText('Beta Users')).toBeInTheDocument();
  });

  it('shows the picker on Features rows only when a percent is saved', () => {
    renderRow({}, false);
    expect(screen.queryByRole('radio', { name: '25%' })).toBeNull();
  });

  it('keeps a saved percent visible on Features rows so it can be cleared', () => {
    renderRow({ rolloutPercent: 25 }, false);
    expect(screen.getByRole('radio', { name: 'All' })).toBeInTheDocument();
  });

  it('hides the picker below Public', () => {
    renderRow({ accessLevel: 'beta', rolloutPercent: 10 });
    expect(screen.queryByRole('radio', { name: '25%' })).toBeNull();
    expect(screen.queryByText('10% of teachers')).toBeNull();
  });
});

describe('previewStatus with a rollout', () => {
  it('says the share and keeps the flag from graduating', () => {
    const p = { ...base, rolloutPercent: 25, betaUsers: ['a@b.c'] };
    expect(previewStatus(p, undefined)).toBe(
      'Live for: 25% of teachers and 1 tester'
    );
    expect(isReadyToGraduate(p, true, undefined)).toBe(false);
    expect(
      isReadyToGraduate({ ...p, rolloutPercent: 100 }, true, undefined)
    ).toBe(true);
  });
});

describe('usageSuffix', () => {
  it('shows the week once a teacher has had the preview', () => {
    expect(usageSuffix(undefined, true)).toBe('');
    expect(usageSuffix({ reach: 0, used: 0 }, true)).toBe('');
    expect(usageSuffix({ reach: 42, used: 17 }, false)).toBe(
      ' · This week: 42 had it'
    );
    expect(usageSuffix({ reach: 42, used: 17 }, true)).toBe(
      ' · This week: 42 had it · 17 used it'
    );
  });
});
