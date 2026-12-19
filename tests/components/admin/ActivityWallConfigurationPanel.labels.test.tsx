import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => [{ id: 'high', name: 'Test High School' }],
}));

import { ActivityWallConfigurationPanel } from '@/components/admin/ActivityWallConfigurationPanel';

describe('ActivityWallConfigurationPanel — building defaults labels', () => {
  it('associates the Default Layout label with its select', () => {
    render(<ActivityWallConfigurationPanel config={{}} onChange={vi.fn()} />);

    expect(screen.getByLabelText('Default Layout')).toBeInTheDocument();
  });

  it('associates the Default Participant Identification label with its select', () => {
    render(<ActivityWallConfigurationPanel config={{}} onChange={vi.fn()} />);

    expect(
      screen.getByLabelText('Default Participant Identification')
    ).toBeInTheDocument();
  });
});
