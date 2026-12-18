import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextUpConfigurationPanel } from './NextUpConfigurationPanel';
import { NextUpGlobalConfig } from '@/types';
import type { Building } from '@/config/buildings';

const mockUseAdminBuildings = vi.fn<() => Building[]>();
vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => mockUseAdminBuildings(),
}));

describe('NextUpConfigurationPanel', () => {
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

    const config: NextUpGlobalConfig = {
      buildingDefaults: {
        schumann: {
          displayCount: 7,
          fontFamily: 'patrick-hand',
          themeColor: '#059669',
        },
      },
    };

    render(
      <NextUpConfigurationPanel config={config} onChange={mockOnChange} />
    );

    expect(screen.getByText('7 names')).toBeInTheDocument();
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

    const config: NextUpGlobalConfig = { buildingDefaults: {} };

    render(
      <NextUpConfigurationPanel config={config} onChange={mockOnChange} />
    );

    fireEvent.change(screen.getByRole('slider'), { target: { value: '5' } });

    expect(mockOnChange).toHaveBeenCalled();
    const updated = mockOnChange.mock.calls[0][0] as NextUpGlobalConfig;
    expect(updated.buildingDefaults?.schumann?.displayCount).toBe(5);
    expect(updated.buildingDefaults?.['schumann-elementary']).toBeUndefined();
  });
});
