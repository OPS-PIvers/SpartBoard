import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TimeToolConfigurationPanel } from './TimeToolConfigurationPanel';
import { TimeToolGlobalConfig } from '@/types';
import type { Building } from '@/config/buildings';

const mockUseAdminBuildings = vi.fn<() => Building[]>();
vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => mockUseAdminBuildings(),
}));

describe('TimeToolConfigurationPanel', () => {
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

    const config: TimeToolGlobalConfig = {
      buildingDefaults: {
        schumann: {
          buildingId: 'schumann',
          mode: 'stopwatch',
        },
      },
    };

    render(
      <TimeToolConfigurationPanel config={config} onChange={mockOnChange} />
    );

    const stopwatchRadio = screen.getByRole('radio', { name: 'Stopwatch' });
    expect(stopwatchRadio).toHaveAttribute('aria-checked', 'true');
    const timerRadio = screen.getByRole('radio', { name: 'Timer' });
    expect(timerRadio).toHaveAttribute('aria-checked', 'false');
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

    const config: TimeToolGlobalConfig = { buildingDefaults: {} };

    render(
      <TimeToolConfigurationPanel config={config} onChange={mockOnChange} />
    );

    fireEvent.click(screen.getByRole('radio', { name: 'Stopwatch' }));

    expect(mockOnChange).toHaveBeenCalledTimes(1);
    const updated = mockOnChange.mock.calls[0][0] as TimeToolGlobalConfig;
    expect(updated.buildingDefaults?.schumann?.mode).toBe('stopwatch');
    expect(updated.buildingDefaults?.['schumann-elementary']).toBeUndefined();
  });
});
