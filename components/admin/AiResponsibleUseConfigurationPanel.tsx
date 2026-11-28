import React from 'react';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useBuildingSelection } from '@/hooks/useBuildingSelection';
import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';
import { tourFieldAttr } from '@/config/tourAnchors';
import {
  AI_POLICY_LINE,
  AI_SCALE_PRESETS,
} from '@/config/aiResponsibleUseContent';
import { resolveAiContent } from '@/utils/aiResponsibleUse';
import type {
  AiResponsibleUseBuildingConfig,
  AiResponsibleUseGlobalConfig,
  AiScalePresetId,
} from '@/types';
import { Card } from '@/components/common/Card';
import { Toggle } from '@/components/common/Toggle';
import { BuildingSelector } from './BuildingSelector';

interface AiResponsibleUseConfigurationPanelProps {
  config: AiResponsibleUseGlobalConfig;
  onChange: (newConfig: AiResponsibleUseGlobalConfig) => void;
}

const PRESET_IDS = Object.keys(AI_SCALE_PRESETS) as AiScalePresetId[];

export const AiResponsibleUseConfigurationPanel: React.FC<
  AiResponsibleUseConfigurationPanelProps
> = ({ config, onChange }) => {
  const BUILDINGS = useAdminBuildings();
  const [selectedBuildingId, setSelectedBuildingId] =
    useBuildingSelection(BUILDINGS);
  const canonicalId = canonicalBuildingId(selectedBuildingId);
  const buildingDefaults = canonicalizeBuildingKeyedRecord(
    config.buildingDefaults ?? {}
  );
  const current: AiResponsibleUseBuildingConfig =
    buildingDefaults[canonicalId] ?? {};
  const resolved = resolveAiContent(current);

  const update = (updates: Partial<AiResponsibleUseBuildingConfig>) =>
    onChange({
      ...config,
      buildingDefaults: {
        ...buildingDefaults,
        [canonicalId]: { ...current, ...updates },
      },
    });

  return (
    <div className="space-y-6">
      <div>
        <label className="text-xxs font-bold text-slate-500 uppercase mb-2 block">
          Building
        </label>
        <BuildingSelector
          selectedId={selectedBuildingId}
          onSelect={setSelectedBuildingId}
        />
      </div>

      <Card rounded="xl" shadow="none" className="bg-slate-50 space-y-5">
        <div>
          <label
            htmlFor="ai-responsible-use-preset"
            className="text-xxs font-bold text-slate-500 uppercase mb-2 block"
          >
            Scale
          </label>
          <select
            id="ai-responsible-use-preset"
            {...tourFieldAttr(
              'admin.widget-config.field',
              'ai-responsible-use',
              'preset'
            )}
            value={resolved.preset}
            onChange={(e) =>
              update({ preset: e.target.value as AiScalePresetId })
            }
            className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded-sm bg-white"
          >
            {PRESET_IDS.map((id) => (
              <option key={id} value={id}>
                {AI_SCALE_PRESETS[id].label}
              </option>
            ))}
          </select>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {resolved.levels.map((level) => (
              <li
                key={level.id}
                className="text-xxs font-bold text-slate-900 rounded-sm px-2 py-0.5"
                style={{ backgroundColor: level.headerColor }}
              >
                {level.title}
              </li>
            ))}
          </ul>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-slate-200 pt-5">
          <div
            className="text-xs font-bold text-slate-700"
            title={AI_POLICY_LINE}
          >
            Show the academic dishonesty policy under the full scale
          </div>
          <Toggle
            label="Show the academic dishonesty policy"
            checked={resolved.showPolicyLine}
            onChange={(checked) => update({ showPolicyLine: checked })}
            size="sm"
            anchor={tourFieldAttr(
              'admin.widget-config.field',
              'ai-responsible-use',
              'showPolicyLine'
            )}
          />
        </div>
      </Card>
    </div>
  );
};
