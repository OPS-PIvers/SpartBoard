import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MaterialsConfigurationPanel } from './MaterialsConfigurationPanel';
import { MaterialsGlobalConfig } from '@/types';

vi.mock('lucide-react', () => {
  function icon(name: string) {
    const Stub = (props: React.HTMLAttributes<HTMLSpanElement>) =>
      React.createElement('span', { 'data-icon': name, ...props });
    Stub.displayName = name;
    return Stub;
  }
  const mocks: Record<string, unknown> = {
    Plus: icon('Plus'),
    Trash2: icon('Trash2'),
    Search: icon('Search'),
    Laptop: icon('Laptop'),
    Backpack: icon('Backpack'),
    Package: icon('Package'),
    HelpCircle: icon('HelpCircle'),
    X: icon('X'),
  };
  return new Proxy(mocks, {
    get(target, prop) {
      if (prop === '__esModule') return true;
      if (prop === 'then') return undefined;
      if (typeof prop === 'string' && !(prop in target)) {
        target[prop] = icon(prop);
      }
      return target[prop as string];
    },
  });
});

const mockUseAdminBuildings = vi.fn(() => [
  { id: 'b1', name: 'Building 1', gradeLevels: [], gradeLabel: 'K-12' },
  { id: 'b2', name: 'Building 2', gradeLevels: [], gradeLabel: 'K-12' },
]);
vi.mock('@/hooks/useAdminBuildings', () => ({
  useAdminBuildings: () => mockUseAdminBuildings(),
}));

vi.mock('@/config/buildings', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/config/buildings')>();
  return {
    ...actual,
    BUILDINGS: [
      { id: 'b1', name: 'Building 1' },
      { id: 'b2', name: 'Building 2' },
    ],
  };
});

vi.mock('@/components/widgets/MaterialsWidget/constants', () => {
  const StubIcon = (props: React.HTMLAttributes<HTMLSpanElement>) =>
    React.createElement('span', { 'data-icon': 'stub', ...props });

  const BUILT_IN = [
    {
      id: 'computer',
      label: 'Computer',
      icon: 'Laptop',
      color: '#3b82f6',
      textColor: '#ffffff',
      iconComponent: StubIcon,
    },
  ];

  return {
    MATERIAL_ICON_FALLBACK: 'Package',
    BUILT_IN_MATERIALS: BUILT_IN,
    MATERIAL_ICON_OPTIONS: ['Backpack'],
    MATERIAL_COLOR_OPTIONS: ['#2563eb'],
    resolveMaterialIcon: () => StubIcon,
    getContrastingTextColor: () => '#ffffff',
    resolveMaterialDefinition: (m: {
      id: string;
      label: string;
      icon: string;
      color: string;
      textColor?: string;
    }) => ({
      ...m,
      textColor: m.textColor ?? '#ffffff',
      iconComponent: StubIcon,
    }),
    getMaterialsCatalog: (config?: {
      customMaterials?: Array<{
        id: string;
        label: string;
        icon: string;
        color: string;
      }>;
    }) => [
      ...BUILT_IN,
      ...(config?.customMaterials ?? []).map((m) => ({
        ...m,
        textColor: '#ffffff',
        iconComponent: StubIcon,
      })),
    ],
    getMaterialMap: (config?: {
      customMaterials?: Array<{
        id: string;
        label: string;
        icon: string;
        color: string;
      }>;
    }) => {
      const catalog = [
        ...BUILT_IN,
        ...(config?.customMaterials ?? []).map((m) => ({
          ...m,
          textColor: '#ffffff',
          iconComponent: StubIcon,
        })),
      ];
      return new Map(catalog.map((m) => [m.id, m]));
    },
  };
});

describe('MaterialsConfigurationPanel', () => {
  const mockOnChange = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('creates a custom material and persists it into config', () => {
    const config: MaterialsGlobalConfig = {
      customMaterials: [],
      buildingDefaults: {
        b1: {
          buildingId: 'b1',
          selectedItems: [],
        },
      },
    };

    render(
      <MaterialsConfigurationPanel config={config} onChange={mockOnChange} />
    );

    fireEvent.change(screen.getByPlaceholderText('Glue sticks'), {
      target: { value: 'Glue Sticks' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add Material' }));

    expect(mockOnChange).toHaveBeenCalledTimes(1);
    const nextConfig = mockOnChange.mock.calls[0][0] as MaterialsGlobalConfig;
    expect(nextConfig.customMaterials).toHaveLength(1);
    expect(nextConfig.customMaterials?.[0]).toMatchObject({
      label: 'Glue Sticks',
      icon: 'Backpack',
    });
  });

  it('removes deleted custom materials from building assignments', () => {
    const config: MaterialsGlobalConfig = {
      customMaterials: [
        {
          id: 'custom-glue',
          label: 'Glue Sticks',
          icon: 'Package',
          color: '#16a34a',
        },
      ],
      buildingDefaults: {
        b1: {
          buildingId: 'b1',
          selectedItems: ['computer', 'custom-glue'],
        },
        b2: {
          buildingId: 'b2',
          selectedItems: ['custom-glue'],
        },
      },
    };

    render(
      <MaterialsConfigurationPanel config={config} onChange={mockOnChange} />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Remove Glue Sticks' }));

    const nextConfig = mockOnChange.mock.calls[0][0] as MaterialsGlobalConfig;
    expect(nextConfig.customMaterials).toEqual([]);
    expect(nextConfig.buildingDefaults.b1.selectedItems).toEqual(['computer']);
    expect(nextConfig.buildingDefaults.b2.selectedItems).toEqual([]);
  });

  it('defaults teacher-created materials on and persists the opt-out', () => {
    const config: MaterialsGlobalConfig = {
      customMaterials: [],
      buildingDefaults: {},
    };

    render(
      <MaterialsConfigurationPanel config={config} onChange={mockOnChange} />
    );

    const toggle = screen.getByRole('checkbox', {
      name: /Let teachers create their own materials/,
    });
    expect(toggle).toBeChecked();

    fireEvent.click(toggle);

    const nextConfig = mockOnChange.mock.calls[0][0] as MaterialsGlobalConfig;
    expect(nextConfig.allowTeacherMaterials).toBe(false);
  });

  it('finds a buildingDefaults entry keyed by the canonical id when the org building record resolves to a legacy raw id', () => {
    mockUseAdminBuildings.mockReturnValueOnce([
      {
        id: 'schumann-elementary',
        name: 'Schumann Elementary',
        gradeLevels: [],
        gradeLabel: 'K-2',
      },
    ]);

    const config: MaterialsGlobalConfig = {
      customMaterials: [],
      buildingDefaults: {
        schumann: { buildingId: 'schumann', selectedItems: ['computer'] },
      },
    };

    render(
      <MaterialsConfigurationPanel config={config} onChange={mockOnChange} />
    );

    expect(
      screen.getByRole('button', { name: 'Deselect All' })
    ).toBeInTheDocument();
  });

  it('saves building defaults under the canonical building id, not the legacy raw id', () => {
    mockUseAdminBuildings.mockReturnValueOnce([
      {
        id: 'schumann-elementary',
        name: 'Schumann Elementary',
        gradeLevels: [],
        gradeLabel: 'K-2',
      },
    ]);

    const config: MaterialsGlobalConfig = {
      customMaterials: [],
      buildingDefaults: {},
    };

    render(
      <MaterialsConfigurationPanel config={config} onChange={mockOnChange} />
    );

    fireEvent.click(screen.getByRole('button', { name: 'Select All' }));

    const nextConfig = mockOnChange.mock.calls[0][0] as MaterialsGlobalConfig;
    expect(nextConfig.buildingDefaults.schumann?.selectedItems).toEqual([
      'computer',
    ]);
    expect(nextConfig.buildingDefaults['schumann-elementary']).toBeUndefined();
  });
});
