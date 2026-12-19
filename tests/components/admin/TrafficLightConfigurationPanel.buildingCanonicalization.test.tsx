import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import type { TrafficLightGlobalConfig } from '@/types';
import type { Building } from '@/config/buildings';

const mockUseAdminBuildings = vi.fn<() => Building[]>();
vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => mockUseAdminBuildings(),
}));

import { TrafficLightConfigurationPanel } from '@/components/admin/TrafficLightConfigurationPanel';

afterEach(cleanup);

describe('TrafficLightConfigurationPanel — legacy building id canonicalization', () => {
  it('finds a buildingDefaults entry keyed by the canonical id when the org building record resolves to a legacy raw id', () => {
    mockUseAdminBuildings.mockReturnValue([
      {
        id: 'orono-high-school',
        name: 'Orono High School',
        gradeLevels: ['9-12'],
        gradeLabel: '9-12',
      },
    ]);

    const config: TrafficLightGlobalConfig = {
      buildingDefaults: {
        high: { buildingId: 'high', active: 'green' },
      },
    };

    render(
      <TrafficLightConfigurationPanel config={config} onChange={vi.fn()} />
    );

    const greenButton = screen.getByRole('button', { name: /Green/ });
    expect(greenButton.className).toContain('bg-green-500');
  });

  it('saves building defaults under the canonical building id, not the legacy raw id', () => {
    mockUseAdminBuildings.mockReturnValue([
      {
        id: 'orono-high-school',
        name: 'Orono High School',
        gradeLevels: ['9-12'],
        gradeLabel: '9-12',
      },
    ]);

    const onChange = vi.fn<(config: TrafficLightGlobalConfig) => void>();
    const config: TrafficLightGlobalConfig = { buildingDefaults: {} };

    render(
      <TrafficLightConfigurationPanel config={config} onChange={onChange} />
    );

    fireEvent.click(screen.getByRole('button', { name: /Red/ }));

    expect(onChange).toHaveBeenCalledTimes(1);
    const updated = onChange.mock.calls[0][0];
    expect(updated.buildingDefaults?.high?.active).toBe('red');
    expect(updated.buildingDefaults?.['orono-high-school']).toBeUndefined();
  });
});
