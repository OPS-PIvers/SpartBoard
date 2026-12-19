import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CountdownConfigurationPanel } from './CountdownConfigurationPanel';
import { CountdownGlobalConfig } from '@/types';
import type { Building } from '@/config/buildings';

const mockUseAdminBuildings = vi.fn<() => Building[]>();
vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => mockUseAdminBuildings(),
}));

describe('CountdownConfigurationPanel', () => {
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

    const config: CountdownGlobalConfig = {
      buildingDefaults: {
        schumann: { buildingId: 'schumann', title: 'Ski Trip' },
      },
    };

    render(
      <CountdownConfigurationPanel config={config} onChange={mockOnChange} />
    );

    expect(screen.getByDisplayValue('Ski Trip')).toBeInTheDocument();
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

    const config: CountdownGlobalConfig = { buildingDefaults: {} };

    render(
      <CountdownConfigurationPanel config={config} onChange={mockOnChange} />
    );

    fireEvent.change(screen.getByPlaceholderText('e.g. Summer Break'), {
      target: { value: 'Field Day' },
    });

    expect(mockOnChange).toHaveBeenCalledTimes(1);
    const updated = mockOnChange.mock.calls[0][0] as CountdownGlobalConfig;
    expect(updated.buildingDefaults?.schumann?.title).toBe('Field Day');
    expect(updated.buildingDefaults?.['schumann-elementary']).toBeUndefined();
  });
});
