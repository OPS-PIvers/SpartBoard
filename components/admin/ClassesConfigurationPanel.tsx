import React from 'react';
import { ClassesGlobalConfig } from '@/types';
import { useBuildingDefaults } from '@/hooks/useBuildingDefaults';
import { BuildingSelector } from './BuildingSelector';
import { SettingsRow } from '@/components/common/SettingsRow';
import { tourFieldAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';

interface ClassesConfigurationPanelProps {
  config: ClassesGlobalConfig;
  onChange: (newConfig: ClassesGlobalConfig) => void;
}

export const ClassesConfigurationPanel: React.FC<
  ClassesConfigurationPanelProps
> = ({ config, onChange }) => {
  const {
    selectedBuildingId: activeTab,
    setSelectedBuildingId: setActiveTab,
    current: activeConfig,
    update: handleUpdate,
  } = useBuildingDefaults(config, onChange, (buildingId) => ({
    buildingId,
    classLinkEnabled: true,
  }));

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
          <SettingsRow
            className="p-4 bg-white rounded-xl border border-slate-200 shadow-xs"
            labelClassName="text-sm font-bold text-slate-700"
            label="Enable ClassLink Sync"
            toggle={{
              checked: activeConfig.classLinkEnabled !== false,
              onChange: (checked) =>
                handleUpdate({ classLinkEnabled: checked }),
              anchor: tourFieldAttr(
                'admin.widget-config.field',
                'classes',
                'classLinkEnabled'
              ),
            }}
          />
        </div>
      </div>
    </div>
  );
};
