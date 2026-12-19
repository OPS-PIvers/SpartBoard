import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QRConfigurationPanel } from './QRConfigurationPanel';
import { QRGlobalConfig } from '@/types';
import type { Building } from '@/config/buildings';

const mockUseAdminBuildings = vi.fn<() => Building[]>();
vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => mockUseAdminBuildings(),
}));

describe('QRConfigurationPanel', () => {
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

    const config: QRGlobalConfig = {
      buildingDefaults: {
        schumann: {
          buildingId: 'schumann',
          defaultUrl: 'https://schumann.example.com',
        },
      },
    };

    render(<QRConfigurationPanel config={config} onChange={mockOnChange} />);

    expect(
      screen.getByDisplayValue('https://schumann.example.com')
    ).toBeInTheDocument();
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

    const config: QRGlobalConfig = { buildingDefaults: {} };

    render(<QRConfigurationPanel config={config} onChange={mockOnChange} />);

    fireEvent.change(screen.getByPlaceholderText('e.g. https://google.com'), {
      target: { value: 'https://new-url.example.com' },
    });

    expect(mockOnChange).toHaveBeenCalled();
    const updated = mockOnChange.mock.calls[0][0] as QRGlobalConfig;
    expect(updated.buildingDefaults?.schumann?.defaultUrl).toBe(
      'https://new-url.example.com'
    );
    expect(updated.buildingDefaults?.['schumann-elementary']).toBeUndefined();
  });
});
