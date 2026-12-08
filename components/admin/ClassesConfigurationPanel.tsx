import React from 'react';
import { ClassesGlobalConfig, BuildingClassesDefaults } from '@/types';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useBuildingSelection } from '@/hooks/useBuildingSelection';
import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';
import { BuildingSelector } from './BuildingSelector';
import { Toggle } from '@/components/common/Toggle';
import { tourFieldAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';

interface ClassesConfigurationPanelProps {
  config: ClassesGlobalConfig;
  onChange: (newConfig: ClassesGlobalConfig) => void;
}

export const ClassesConfigurationPanel: React.FC<
  ClassesConfigurationPanelProps
> = ({ config, onChange }) => {
  const BUILDINGS = useAdminBuildings();
  const [activeTab, setActiveTab] = useBuildingSelection(BUILDINGS);
  // useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.
  const canonicalId = canonicalBuildingId(activeTab);

  const buildingDefaults = canonicalizeBuildingKeyedRecord(
    config.buildingDefaults ?? {}
  );
  const activeConfig: BuildingClassesDefaults = buildingDefaults[
    canonicalId
  ] || {
    buildingId: canonicalId,
    classLinkEnabled: true,
  };

  const handleUpdate = (updates: Partial<BuildingClassesDefaults>) => {
    const newBuildingDefaults = {
      ...buildingDefaults,
      [canonicalId]: {
        ...activeConfig,
        ...updates,
      },
    };
    onChange({
      ...config,
      buildingDefaults: newBuildingDefaults,
    });
  };

  return (
    <div className="space-y-4">
      <BuildingSelector selectedId={activeTab} onSelect={setActiveTab} />

      <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 space-y-6">
        <div>
          <SectionLabel
            as="h4"
            size="sm"
            weight="black"
            tone="strong"
            space="xl"
          >
            ClassLink Integration
          </SectionLabel>
          <div className="flex items-center justify-between p-4 bg-white rounded-xl border border-slate-200 shadow-xs">
            <div>
              <span className="text-sm font-bold text-slate-700 block">
                Enable ClassLink Sync
              </span>
            </div>
            <Toggle
              label="Enable ClassLink Sync"
              checked={activeConfig.classLinkEnabled !== false}
              onChange={(checked) =>
                handleUpdate({ classLinkEnabled: checked })
              }
              size="sm"
              anchor={tourFieldAttr(
                'admin.widget-config.field',
                'classes',
                'classLinkEnabled'
              )}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
