import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfessionalLearningGate } from '@/components/professionalLearning/ProfessionalLearningGate';

const access = vi.hoisted(() => ({ on: false }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 'u1' },
    loading: false,
    globalPermissionsLoaded: true,
    isAdmin: false,
    canAccessFeature: () => access.on,
  }),
}));
vi.mock('@/components/professionalLearning/ProfessionalLearningPage', () => ({
  ProfessionalLearningPage: () => <p>Learning page</p>,
}));

const replace = vi.fn();
const openAt = (search: string) => {
  vi.stubGlobal('location', { ...window.location, search, replace });
  render(<ProfessionalLearningGate />);
};

describe('ProfessionalLearningGate', () => {
  beforeEach(() => {
    access.on = false;
    replace.mockClear();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('sends staff without Professional Learning to their board', () => {
    openAt('');
    expect(replace).toHaveBeenCalledWith('/');
    expect(screen.queryByRole('status')?.textContent ?? '').not.toContain(
      "isn't available"
    );
  });

  it('says why a link to one module does not open', () => {
    openAt('?module=m1');
    expect(replace).not.toHaveBeenCalled();
    expect(
      screen.getByText(/isn't available for your account yet/)
    ).toBeInTheDocument();
  });

  it('opens Professional Learning for staff who have it', async () => {
    access.on = true;
    openAt('');
    expect(await screen.findByText('Learning page')).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });
});
