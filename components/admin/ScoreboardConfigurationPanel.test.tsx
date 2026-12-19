import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ScoreboardConfigurationPanel } from './ScoreboardConfigurationPanel';
import { ScoreboardGlobalConfig } from '@/types';
import type { Building } from '@/config/buildings';

const mockUseAdminBuildings = vi.fn<() => Building[]>();
vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => mockUseAdminBuildings(),
}));

describe('ScoreboardConfigurationPanel', () => {
  const mockOnChange = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('finds a buildingDefaults entry keyed by the canonical id when the org building record resolves to a legacy raw id', () => {
    mockUseAdminBuildings.mockReturnValue([
      {
        id: 'schumann-elementary',
        name: 'Schumann Elementary',
        gradeLevels: ['k-2'],
        gradeLabel: 'K-2',
      },
    ]);

    const config: ScoreboardGlobalConfig = {
      buildingDefaults: {
        schumann: {
          buildingId: 'schumann',
          teams: [{ id: 'team-1', name: 'Saved Team', color: 'bg-blue-500' }],
        },
      },
    };

    render(
      <ScoreboardConfigurationPanel config={config} onChange={mockOnChange} />
    );

    expect(screen.getByDisplayValue('Saved Team')).toBeInTheDocument();
  });

  it('saves building defaults under the canonical building id, not the legacy raw id', () => {
    mockUseAdminBuildings.mockReturnValue([
      {
        id: 'schumann-elementary',
        name: 'Schumann Elementary',
        gradeLevels: ['k-2'],
        gradeLabel: 'K-2',
      },
    ]);

    const config: ScoreboardGlobalConfig = { buildingDefaults: {} };

    render(
      <ScoreboardConfigurationPanel config={config} onChange={mockOnChange} />
    );

    fireEvent.click(screen.getByText('Add Team'));

    expect(mockOnChange).toHaveBeenCalledTimes(1);
    const updated = mockOnChange.mock.calls[0][0] as ScoreboardGlobalConfig;
    expect(updated.buildingDefaults?.schumann?.teams).toHaveLength(3);
    expect(updated.buildingDefaults?.['schumann-elementary']).toBeUndefined();
  });
});
