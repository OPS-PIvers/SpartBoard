import { tourFieldAttr } from '@/config/tourAnchors';
import React from 'react';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useBuildingSelection } from '@/hooks/useBuildingSelection';
import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';
import { BuildingSelector } from './BuildingSelector';
import { WIDGET_DEFAULTS } from '@/config/widgetDefaults';
import {
  SyntaxFramerGlobalConfig,
  BuildingSyntaxFramerDefaults,
  SyntaxFramerConfig,
} from '@/types';
import { Calculator, Type, AlignLeft, AlignCenter } from 'lucide-react';
import { SectionLabel } from '@/components/common/SectionLabel';

interface SyntaxFramerConfigurationPanelProps {
  config: SyntaxFramerGlobalConfig;
  onChange: (newConfig: SyntaxFramerGlobalConfig) => void;
}

export const SyntaxFramerConfigurationPanel: React.FC<
  SyntaxFramerConfigurationPanelProps
> = ({ config, onChange }) => {
  const BUILDINGS = useAdminBuildings();
  const [selectedBuildingId, setSelectedBuildingId] =
    useBuildingSelection(BUILDINGS);

  const defaultFramerConfig = WIDGET_DEFAULTS['syntax-framer']
    ?.config as SyntaxFramerConfig;
  const defaultMode = defaultFramerConfig?.mode ?? 'text';
  const defaultAlignment = defaultFramerConfig?.alignment ?? 'center';

  const canonicalId = canonicalBuildingId(selectedBuildingId);
  const buildingDefaults = canonicalizeBuildingKeyedRecord(
    config.buildingDefaults ?? {}
  );
  const currentBuildingConfig: BuildingSyntaxFramerDefaults = buildingDefaults[
    canonicalId
  ] ?? {
    buildingId: canonicalId,
    mode: defaultMode,
    alignment: defaultAlignment,
  };

  const handleUpdate = (updates: Partial<BuildingSyntaxFramerDefaults>) => {
    const updatedBuildingConfig = { ...currentBuildingConfig, ...updates };
    onChange({
      ...config,
      buildingDefaults: {
        ...buildingDefaults,
        [canonicalId]: updatedBuildingConfig,
      },
    });
  };

  return (
    <div className="space-y-4">
      {/* Building Tabs */}
      <BuildingSelector
        selectedId={selectedBuildingId}
        onSelect={setSelectedBuildingId}
        idPrefix="syntax-framer-building"
        ariaLabel="Select building for Syntax Framer defaults"
      />

      <div
        role="tabpanel"
        aria-labelledby={`syntax-framer-building-tab-${selectedBuildingId}`}
        className="bg-slate-50 rounded-2xl border border-slate-200 p-5 space-y-6"
      >
        <div>
          <SectionLabel
            size="sm"
            weight="black"
            tone="strong"
            space="lg"
            className="flex items-center gap-2"
          >
            <Calculator className="w-4 h-4 text-slate-400" />
            Default Input Mode
          </SectionLabel>
          <div className="flex gap-2">
            <button
              type="button"
              aria-pressed={
                (currentBuildingConfig.mode ?? defaultMode) === 'text'
              }
              className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-lg border text-sm font-bold transition-colors ${
                (currentBuildingConfig.mode ?? defaultMode) === 'text'
                  ? 'bg-blue-50 border-blue-200 text-blue-700'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
              onClick={() => handleUpdate({ mode: 'text' })}
              {...tourFieldAttr(
                'admin.widget-config.field',
                'syntax-framer',
                'mode-text'
              )}
            >
              <Type className="w-4 h-4" />
              Text
            </button>
            <button
              type="button"
              aria-pressed={
                (currentBuildingConfig.mode ?? defaultMode) === 'math'
              }
              className={`flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-lg border text-sm font-bold transition-colors ${
                (currentBuildingConfig.mode ?? defaultMode) === 'math'
                  ? 'bg-blue-50 border-blue-200 text-blue-700'
                  : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
              onClick={() => handleUpdate({ mode: 'math' })}
              {...tourFieldAttr(
                'admin.widget-config.field',
                'syntax-framer',
                'mode-math'
              )}
            >
              <Calculator className="w-4 h-4" />
              Math
            </button>
          </div>
        </div>

        <div>
          <SectionLabel
            size="sm"
            weight="black"
            tone="strong"
            space="lg"
            className="flex items-center gap-2"
          >
            <AlignLeft className="w-4 h-4 text-slate-400" />
            Default Alignment
          </SectionLabel>
          <div className="flex gap-2">
            <button
              type="button"
              className={`flex-1 flex items-center justify-center py-2 px-3 rounded-lg border transition-colors ${
                (currentBuildingConfig.alignment ?? defaultAlignment) === 'left'
                  ? 'bg-slate-100 border-slate-300 text-slate-900 shadow-xs'
                  : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
              }`}
              onClick={() => handleUpdate({ alignment: 'left' })}
              {...tourFieldAttr(
                'admin.widget-config.field',
                'syntax-framer',
                'alignment-left'
              )}
              title="Align Left"
              aria-label="Align Left"
              aria-pressed={
                (currentBuildingConfig.alignment ?? defaultAlignment) === 'left'
              }
            >
              <AlignLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              className={`flex-1 flex items-center justify-center py-2 px-3 rounded-lg border transition-colors ${
                (currentBuildingConfig.alignment ?? defaultAlignment) ===
                'center'
                  ? 'bg-slate-100 border-slate-300 text-slate-900 shadow-xs'
                  : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
              }`}
              onClick={() => handleUpdate({ alignment: 'center' })}
              {...tourFieldAttr(
                'admin.widget-config.field',
                'syntax-framer',
                'alignment-center'
              )}
              title="Align Center"
              aria-label="Align Center"
              aria-pressed={
                (currentBuildingConfig.alignment ?? defaultAlignment) ===
                'center'
              }
            >
              <AlignCenter className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
