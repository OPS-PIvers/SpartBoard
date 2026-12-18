import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';

vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => [{ id: 'b1', name: 'Test School' }],
}));

import { ExpectationsConfigurationPanel } from '@/components/admin/ExpectationsConfigurationPanel';

afterEach(cleanup);

describe('ExpectationsConfigurationPanel — label associations', () => {
  it('names the category toggle and each per-option toggle', () => {
    render(
      <ExpectationsConfigurationPanel
        config={{ buildings: {} }}
        onChange={vi.fn()}
      />
    );

    expect(
      screen.getByRole('switch', { name: 'Enable Volume Options category' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('switch', { name: 'Enable Silence' })
    ).toBeInTheDocument();
  });
});
