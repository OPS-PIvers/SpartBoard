import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DiceConfigurationPanel } from './DiceConfigurationPanel';
import { DiceGlobalConfig } from '@/types';
import type { Building } from '@/config/buildings';

const mockUseAdminBuildings = vi.fn<() => Building[]>();
vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => mockUseAdminBuildings(),
}));

describe('DiceConfigurationPanel', () => {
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

    const config: DiceGlobalConfig = {
      buildingDefaults: {
        schumann: {
          buildingId: 'schumann',
          count: 4,
        },
      },
    };

    render(<DiceConfigurationPanel config={config} onChange={mockOnChange} />);

    const fourButton = screen.getByText('4');
    expect(fourButton.className).toContain('bg-brand-blue-primary');
    const oneButton = screen.getByText('1');
    expect(oneButton.className).not.toContain('bg-brand-blue-primary');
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

    const config: DiceGlobalConfig = { buildingDefaults: {} };

    render(<DiceConfigurationPanel config={config} onChange={mockOnChange} />);

    fireEvent.click(screen.getByText('3'));

    expect(mockOnChange).toHaveBeenCalledTimes(1);
    const updated = mockOnChange.mock.calls[0][0] as DiceGlobalConfig;
    expect(updated.buildingDefaults?.schumann?.count).toBe(3);
    expect(updated.buildingDefaults?.['schumann-elementary']).toBeUndefined();
  });
});
