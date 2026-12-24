import React, { useId } from 'react';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useBuildingSelection } from '@/hooks/useBuildingSelection';
import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';
import { BuildingSelector } from './BuildingSelector';
import { DrawingGlobalConfig, BuildingDrawingDefaults } from '@/types';
import { WIDGET_PALETTE } from '@/config/colors';
import { Pencil, Palette } from 'lucide-react';
import { Card } from '@/components/common/Card';
import { tourFieldAttr } from '@/config/tourAnchors';

interface DrawingConfigurationPanelProps {
  config: DrawingGlobalConfig;
  onChange: (newConfig: DrawingGlobalConfig) => void;
}

export const DrawingConfigurationPanel: React.FC<
  DrawingConfigurationPanelProps
> = ({ config, onChange }) => {
  const fieldId = useId();
  const BUILDINGS = useAdminBuildings();
  const [selectedBuildingId, setSelectedBuildingId] =
    useBuildingSelection(BUILDINGS);
  const canonicalId = canonicalBuildingId(selectedBuildingId);

  const buildingDefaults = canonicalizeBuildingKeyedRecord(
    config.buildingDefaults ?? {}
  );
  const currentBuildingConfig: BuildingDrawingDefaults = buildingDefaults[
    canonicalId
  ] ?? {
    buildingId: canonicalId,
  };

  const handleUpdateBuilding = (updates: Partial<BuildingDrawingDefaults>) => {
    onChange({
      ...config,
      buildingDefaults: {
        ...buildingDefaults,
        [canonicalId]: {
          ...currentBuildingConfig,
          ...updates,
        },
      },
    });
  };

  const NUM_COLOR_PRESETS = 5;

  const activeWidth = currentBuildingConfig.width ?? 4;

  const activePalette = (() => {
    const raw = currentBuildingConfig.customColors ?? [];
    const normalized = raw.slice(0, NUM_COLOR_PRESETS);
    while (normalized.length < NUM_COLOR_PRESETS) {
      normalized.push(
        WIDGET_PALETTE[normalized.length % WIDGET_PALETTE.length]
      );
    }
    return normalized;
  })();

  const handleColorChange = (index: number, newColor: string) => {
    const nextColors = [...activePalette];
    nextColors[index] = newColor;
    handleUpdateBuilding({ customColors: nextColors });
  };

  return (
    <div className="space-y-6">
      {/* Building Selector */}
      <div>
        <label className="text-xxs font-bold text-slate-500 uppercase mb-2 block">
          Configure Building Drawing Defaults
        </label>
        <BuildingSelector
          selectedId={selectedBuildingId}
          onSelect={setSelectedBuildingId}
        />
      </div>

      <Card rounded="xl" shadow="none" className="bg-slate-50 space-y-6">
        {/* Default Brush Thickness */}
        <div>
          <label
            htmlFor={`${fieldId}-default-brush-thickness`}
            className="text-xxs font-bold text-slate-500 uppercase mb-2 block flex items-center gap-1.5"
          >
            <Pencil className="w-3 h-3" /> Default Brush Thickness
          </label>
          <div className="flex items-center gap-4 px-2">
            <input
              id={`${fieldId}-default-brush-thickness`}
              type="range"
              {...tourFieldAttr(
                'admin.widget-config.field',
                'drawing',
                'width'
              )}
              min="1"
              max="20"
              step="1"
              value={activeWidth}
              onChange={(e) =>
                handleUpdateBuilding({ width: parseInt(e.target.value, 10) })
              }
              className="flex-1 accent-brand-blue-primary h-1.5 bg-white border border-slate-200 rounded-lg appearance-none cursor-pointer"
            />
            <span className="w-10 text-center font-mono text-slate-700 text-xs">
              {activeWidth}px
            </span>
          </div>
        </div>

        {/* Default Color Presets */}
        <div>
          <label className="text-xxs font-bold text-slate-500 uppercase mb-2 block flex items-center gap-1.5">
            <Palette className="w-3 h-3" /> Default Color Presets (
            {NUM_COLOR_PRESETS})
          </label>
          <div className="flex gap-2 px-2">
            {activePalette.map((c, i) => (
              <div
                key={i}
                className="w-10 h-10 rounded-lg border-2 border-white shadow-xs ring-1 ring-slate-200 relative overflow-hidden transition-transform hover:scale-110"
                style={{ backgroundColor: c }}
              >
                <input
                  type="color"
                  {...tourFieldAttr(
                    'admin.widget-config.field',
                    'drawing',
                    `color-${i}`
                  )}
                  value={c}
                  onChange={(e) => handleColorChange(i, e.target.value)}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  title="Change preset color"
                />
              </div>
            ))}
          </div>
        </div>
      </Card>
    </div>
  );
};
