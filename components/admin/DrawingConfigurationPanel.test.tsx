import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DrawingConfigurationPanel } from './DrawingConfigurationPanel';
import { DrawingGlobalConfig } from '@/types';
import type { Building } from '@/config/buildings';

const mockUseAdminBuildings = vi.fn<() => Building[]>(() => [
  { id: 'b1', name: 'Building 1', gradeLevels: [], gradeLabel: '' },
  { id: 'b2', name: 'Building 2', gradeLevels: [], gradeLabel: '' },
]);
vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => mockUseAdminBuildings(),
}));

describe('DrawingConfigurationPanel', () => {
  const mockConfig: DrawingGlobalConfig = {
    buildingDefaults: {
      b1: {
        buildingId: 'b1',
        width: 5,
        customColors: ['#FF0000', '#00FF00', '#0000FF', '#FFFF00', '#FF00FF'],
      },
    },
  };

  const mockOnChange = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders correctly with initial config', () => {
    render(
      <DrawingConfigurationPanel config={mockConfig} onChange={mockOnChange} />
    );

    expect(
      screen.getByText('Configure Building Drawing Defaults')
    ).toBeInTheDocument();
    expect(screen.getAllByText('Building 1').length).toBeGreaterThan(0);

    const widthInput = screen.getByRole('slider');
    expect(widthInput).toHaveValue('5');
  });

  it('does not render mode toggle (mode is now picked at click-time)', () => {
    render(
      <DrawingConfigurationPanel config={mockConfig} onChange={mockOnChange} />
    );
    expect(screen.queryByText('Overlay (Annotate)')).toBeNull();
    expect(screen.queryByText('Default Mode')).toBeNull();
  });

  it('updates width when changed', () => {
    render(
      <DrawingConfigurationPanel config={mockConfig} onChange={mockOnChange} />
    );

    const widthInput = screen.getByRole('slider');
    fireEvent.change(widthInput, { target: { value: '10' } });

    expect(mockOnChange).toHaveBeenCalled();
    const lastCall = mockOnChange.mock.calls[0][0] as DrawingGlobalConfig;
    expect(lastCall.buildingDefaults['b1']?.width).toBe(10);
  });

  it('updates colors when hex value is changed', () => {
    render(
      <DrawingConfigurationPanel config={mockConfig} onChange={mockOnChange} />
    );

    const colorInputs = screen.getAllByTitle('Change preset color');
    fireEvent.change(colorInputs[0], { target: { value: '#000000' } });

    expect(mockOnChange).toHaveBeenCalled();
    const lastCall = mockOnChange.mock.calls[0][0] as DrawingGlobalConfig;
    expect(lastCall.buildingDefaults['b1']?.customColors?.[0]).toBe('#000000');
  });

  it('switches buildings', () => {
    render(
      <DrawingConfigurationPanel config={mockConfig} onChange={mockOnChange} />
    );

    const b2Button = screen.getByRole('tab', { name: 'Building 2' });
    fireEvent.click(b2Button);

    const widthInput = screen.getByRole('slider');
    expect(widthInput).toHaveValue('4');

    fireEvent.change(widthInput, { target: { value: '8' } });

    expect(mockOnChange).toHaveBeenCalled();
    const lastCall = mockOnChange.mock.calls[0][0] as DrawingGlobalConfig;
    expect(lastCall.buildingDefaults['b2']?.width).toBe(8);
    expect(lastCall.buildingDefaults['b1']?.width).toBe(5);
  });

  it('finds a buildingDefaults entry keyed by the canonical id when the org building record resolves to a legacy raw id', () => {
    mockUseAdminBuildings.mockReturnValueOnce([
      {
        id: 'schumann-elementary',
        name: 'Schumann Elementary',
        gradeLevels: ['k-2'],
        gradeLabel: 'K-2',
      },
    ]);

    const config: DrawingGlobalConfig = {
      buildingDefaults: {
        schumann: { buildingId: 'schumann', width: 12 },
      },
    };

    render(
      <DrawingConfigurationPanel config={config} onChange={mockOnChange} />
    );

    expect(screen.getByRole('slider')).toHaveValue('12');
  });

  it('saves building defaults under the canonical building id, not the legacy raw id', () => {
    mockUseAdminBuildings.mockReturnValueOnce([
      {
        id: 'schumann-elementary',
        name: 'Schumann Elementary',
        gradeLevels: ['k-2'],
        gradeLabel: 'K-2',
      },
    ]);

    const config: DrawingGlobalConfig = { buildingDefaults: {} };

    render(
      <DrawingConfigurationPanel config={config} onChange={mockOnChange} />
    );

    fireEvent.change(screen.getByRole('slider'), { target: { value: '9' } });

    expect(mockOnChange).toHaveBeenCalled();
    const updated = mockOnChange.mock.calls[0][0] as DrawingGlobalConfig;
    expect(updated.buildingDefaults?.schumann?.width).toBe(9);
    expect(updated.buildingDefaults?.['schumann-elementary']).toBeUndefined();
  });
});
