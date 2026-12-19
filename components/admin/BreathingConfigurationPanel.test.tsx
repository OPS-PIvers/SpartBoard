import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BreathingConfigurationPanel } from './BreathingConfigurationPanel';
import { BreathingGlobalConfig } from '@/types';
import type { Building } from '@/config/buildings';
import { WIDGET_PALETTE } from '@/config/colors';

const mockUseAdminBuildings = vi.fn<() => Building[]>();
vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => mockUseAdminBuildings(),
}));

describe('BreathingConfigurationPanel', () => {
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

    const config: BreathingGlobalConfig = {
      buildingDefaults: {
        schumann: {
          buildingId: 'schumann',
          pattern: '4-7-8',
        },
      },
    };

    render(
      <BreathingConfigurationPanel config={config} onChange={mockOnChange} />
    );

    expect(screen.getByText('Relaxing Breath')).toHaveClass(
      'bg-brand-blue-primary'
    );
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

    const config: BreathingGlobalConfig = { buildingDefaults: {} };

    render(
      <BreathingConfigurationPanel config={config} onChange={mockOnChange} />
    );

    fireEvent.click(screen.getByText('Box Breathing'));

    expect(mockOnChange).toHaveBeenCalledTimes(1);
    const updated = mockOnChange.mock.calls[0][0] as BreathingGlobalConfig;
    expect(updated.buildingDefaults?.schumann?.pattern).toBe('4-4-4-4');
    expect(updated.buildingDefaults?.['schumann-elementary']).toBeUndefined();
  });

  it('keeps exactly one color swatch tabbable when no override is set, falling back to the first swatch', () => {
    mockUseAdminBuildings.mockReturnValue([
      {
        id: 'schumann',
        name: 'Schumann Elementary',
        gradeLevels: ['k-2'],
        gradeLabel: 'K-2',
      },
    ]);

    const config: BreathingGlobalConfig = { buildingDefaults: {} };

    render(
      <BreathingConfigurationPanel config={config} onChange={mockOnChange} />
    );

    const swatches = screen.getAllByRole('radio', { name: /Select color/ });
    const tabbable = swatches.filter(
      (el) => el.getAttribute('tabindex') === '0'
    );
    expect(tabbable).toHaveLength(1);
    expect(tabbable[0]).toBe(swatches[0]);
    swatches.forEach((el) =>
      expect(el).toHaveAttribute('aria-checked', 'false')
    );
  });

  it('marks the matching color swatch as checked and tabbable once an override is set', () => {
    mockUseAdminBuildings.mockReturnValue([
      {
        id: 'schumann',
        name: 'Schumann Elementary',
        gradeLevels: ['k-2'],
        gradeLabel: 'K-2',
      },
    ]);

    const config: BreathingGlobalConfig = {
      buildingDefaults: {
        schumann: { buildingId: 'schumann', color: WIDGET_PALETTE[2] },
      },
    };

    render(
      <BreathingConfigurationPanel config={config} onChange={mockOnChange} />
    );

    const swatches = screen.getAllByRole('radio', { name: /Select color/ });
    const tabbable = swatches.filter(
      (el) => el.getAttribute('tabindex') === '0'
    );
    expect(tabbable).toHaveLength(1);
    expect(tabbable[0]).toBe(swatches[2]);
    expect(swatches[2]).toHaveAttribute('aria-checked', 'true');
  });
});
