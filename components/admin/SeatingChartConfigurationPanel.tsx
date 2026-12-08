import React from 'react';
import { SeatingChartGlobalConfig } from '@/types';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useBuildingSelection } from '@/hooks/useBuildingSelection';
import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';
import { BuildingSelector } from './BuildingSelector';
import { tourFieldAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';
interface SeatingChartConfigurationPanelProps {
  config: Record<string, unknown>;
  onChange: (newConfig: Record<string, unknown>) => void;
}

export const SeatingChartConfigurationPanel: React.FC<
  SeatingChartConfigurationPanelProps
> = ({ config, onChange }) => {
  const BUILDINGS = useAdminBuildings();
  const [activeBuildingId, setActiveBuildingId] =
    useBuildingSelection(BUILDINGS);

  if (!activeBuildingId) {
    return (
      <div className="p-4 text-sm text-slate-500">No buildings configured.</div>
    );
  }

  // Cast the generic config to our specific type
  const globalConfig = config as unknown as SeatingChartGlobalConfig;
  // useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.
  const canonicalId = canonicalBuildingId(activeBuildingId);
  const buildingDefaults = canonicalizeBuildingKeyedRecord(
    globalConfig.buildingDefaults ?? {}
  );
  const currentDefaults = buildingDefaults[canonicalId] ?? {
    buildingId: canonicalId,
    rosterMode: 'class',
  };

  const updateCurrentDefaults = (updates: Partial<typeof currentDefaults>) => {
    const newDefaults = {
      ...currentDefaults,
      ...updates,
      buildingId: canonicalId,
    };

    onChange({
      ...globalConfig,
      buildingDefaults: {
        ...buildingDefaults,
        [canonicalId]: newDefaults,
      },
    });
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
      {/* Building Tabs */}
      <div className="border-b border-slate-200 bg-slate-50 px-2 pt-2">
        <BuildingSelector
          selectedId={activeBuildingId}
          onSelect={setActiveBuildingId}
        />
      </div>

      <div className="p-5 space-y-6">
        <div className="space-y-4">
          <SectionLabel
            as="h3"
            size="sm"
            weight="black"
            tone="strong"
            space="none"
          >
            Seating Chart Building Defaults
          </SectionLabel>
          <p className="text-xs text-slate-500">
            Configure the default settings that are applied when a teacher in
            this building adds the Seating Chart widget to their dashboard.
          </p>

          <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 space-y-5">
            <div>
              <label className="text-xs font-bold text-slate-700 block mb-2">
                Default Roster Source
              </label>
              <select
                {...tourFieldAttr(
                  'admin.widget-config.field',
                  'seating-chart',
                  'rosterMode'
                )}
                value={currentDefaults.rosterMode ?? 'class'}
                onChange={(e) => {
                  const newRosterMode = e.target.value as 'class' | 'custom';
                  const updates: Partial<typeof currentDefaults> = {
                    rosterMode: newRosterMode,
                  };
                  updateCurrentDefaults(updates);
                }}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-brand-blue-primary outline-hidden font-bold bg-white"
              >
                <option value="class">ClassLink Roster</option>
                <option value="custom">Custom Roster</option>
              </select>
            </div>

            {currentDefaults.rosterMode === 'custom' && (
              <div className="bg-blue-50/50 p-4 rounded-xl border border-blue-100 flex gap-3 text-blue-700">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="shrink-0 mt-0.5"
                >
                  <circle cx="12" cy="12" r="10" />
                  <line x1="12" x2="12" y1="8" y2="12" />
                  <line x1="12" x2="12.01" y1="16" y2="16" />
                </svg>
                <p className="text-xs leading-relaxed">
                  Teachers enter names on their own board.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
