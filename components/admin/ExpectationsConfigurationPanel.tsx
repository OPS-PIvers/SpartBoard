import { tourFieldAttr } from '@/config/tourAnchors';
import { TextField } from '@/components/common/TextField';
import { Card } from '@/components/common/Card';
import React from 'react';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useBuildingSelection } from '@/hooks/useBuildingSelection';
import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';
import { BuildingSelector } from './BuildingSelector';
import { ExpectationsGlobalConfig, ExpectationsOptionOverride } from '@/types';
import { Toggle } from '@/components/common/Toggle';
import {
  VOLUME_OPTIONS,
  GROUP_OPTIONS,
  INTERACTION_OPTIONS,
} from '@/config/expectationsData';
import { SectionLabel } from '@/components/common/SectionLabel';

interface ExpectationsConfigurationPanelProps {
  config: ExpectationsGlobalConfig;
  onChange: (newConfig: ExpectationsGlobalConfig) => void;
}

export const ExpectationsConfigurationPanel: React.FC<
  ExpectationsConfigurationPanelProps
> = ({ config, onChange }) => {
  const BUILDINGS = useAdminBuildings();
  const [selectedBuildingId, setSelectedBuildingId] =
    useBuildingSelection(BUILDINGS);

  // useAdminBuildings() can return a legacy long-form id; key `buildings` off the canonical id.
  const canonicalId = canonicalBuildingId(selectedBuildingId);
  const buildingsConfig = canonicalizeBuildingKeyedRecord(
    config.buildings ?? {}
  );
  const currentBuildingConfig = buildingsConfig[canonicalId] ?? {
    volumeOverrides: {},
    groupOverrides: {},
    interactionOverrides: {},
    showVolume: true,
    showGroup: true,
    showInteraction: true,
  };

  const handleUpdateBuilding = (
    updates: Partial<typeof currentBuildingConfig>
  ) => {
    onChange({
      ...config,
      buildings: {
        ...buildingsConfig,
        [canonicalId]: {
          ...currentBuildingConfig,
          ...updates,
        },
      },
    });
  };

  interface OptionBase {
    id: string | number;
    label: string;
    sub?: string;
    icon?: React.ElementType;
  }

  const renderOptionEditor = (
    title: string,
    options: OptionBase[],
    overrideMap: Record<string | number, ExpectationsOptionOverride> = {},
    onUpdateMap: (
      map: Record<string | number, ExpectationsOptionOverride>
    ) => void,
    hasSub: boolean,
    categoryEnabled: boolean,
    onToggleCategory: (enabled: boolean) => void
  ) => {
    return (
      <div className="space-y-3 mb-8 last:mb-0">
        <div className="flex items-center justify-between">
          <SectionLabel
            as="h5"
            size="xs"
            weight="black"
            tone="strong"
            space="none"
          >
            {title}
          </SectionLabel>
          <div className="flex items-center gap-2">
            <span className="text-xxxs font-black text-slate-400 uppercase">
              Enable Category
            </span>
            <Toggle
              label={`Enable ${title} category`}
              checked={categoryEnabled}
              onChange={onToggleCategory}
              size="sm"
              anchor={tourFieldAttr(
                'admin.widget-config.field',
                'expectations',
                `category-${title}`
              )}
            />
          </div>
        </div>

        <div
          className={`space-y-2 transition-all duration-200 ${
            categoryEnabled
              ? 'opacity-100'
              : 'opacity-40 grayscale pointer-events-none'
          }`}
        >
          {options.map((opt) => {
            const override = overrideMap[opt.id] ?? { enabled: true };
            const Icon: React.ElementType | undefined = opt.icon;
            return (
              <div
                key={opt.id}
                className={`bg-white border rounded-lg p-3 flex items-center gap-4 transition-colors ${
                  override.enabled
                    ? 'border-slate-200'
                    : 'border-slate-100 opacity-60'
                }`}
              >
                <Toggle
                  label={`Enable ${opt.label}`}
                  checked={override.enabled}
                  onChange={(checked) =>
                    onUpdateMap({
                      ...overrideMap,
                      [opt.id]: { ...override, enabled: checked },
                    })
                  }
                  size="sm"
                  anchor={tourFieldAttr(
                    'admin.widget-config.field',
                    'expectations',
                    `enable-${title}-${opt.id}`
                  )}
                />
                {Icon && (
                  <div className="w-8 h-8 rounded-sm bg-slate-100 flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5 text-slate-500" />
                  </div>
                )}
                <div className="flex-1 grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xxxs font-bold text-slate-400 uppercase mb-1 block">
                      Label (Default: {opt.label})
                    </label>
                    <TextField
                      value={override.customLabel ?? ''}
                      onChange={(v) =>
                        onUpdateMap({
                          ...overrideMap,
                          [opt.id]: {
                            ...override,
                            customLabel: v || undefined,
                          },
                        })
                      }
                      placeholder={opt.label}
                      anchor={tourFieldAttr(
                        'admin.widget-config.field',
                        'expectations',
                        `label-${title}-${opt.id}`
                      )}
                      disabled={!override.enabled}
                      size="xs"
                    />
                  </div>
                  {hasSub && (
                    <div>
                      <label className="text-xxxs font-bold text-slate-400 uppercase mb-1 block">
                        Subtext (Default: {opt.sub})
                      </label>
                      <TextField
                        value={override.customSub ?? ''}
                        onChange={(v) =>
                          onUpdateMap({
                            ...overrideMap,
                            [opt.id]: {
                              ...override,
                              customSub: v || undefined,
                            },
                          })
                        }
                        placeholder={opt.sub}
                        anchor={tourFieldAttr(
                          'admin.widget-config.field',
                          'expectations',
                          `sub-${title}-${opt.id}`
                        )}
                        disabled={!override.enabled}
                        size="xs"
                      />
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Building Selector */}
      <div>
        <label className="text-xxs font-bold text-slate-500 uppercase mb-1 block">
          Select Building to Configure
        </label>
        <BuildingSelector
          selectedId={selectedBuildingId}
          onSelect={setSelectedBuildingId}
        />
      </div>

      <Card rounded="xl" shadow="none" className="bg-slate-50">
        {renderOptionEditor(
          'Volume Options',
          VOLUME_OPTIONS as OptionBase[],
          currentBuildingConfig.volumeOverrides,
          (map) => handleUpdateBuilding({ volumeOverrides: map }),
          true,
          currentBuildingConfig.showVolume ?? true,
          (enabled) => handleUpdateBuilding({ showVolume: enabled })
        )}

        {renderOptionEditor(
          'Group Options',
          GROUP_OPTIONS.filter((o) => o.id !== null) as OptionBase[],
          currentBuildingConfig.groupOverrides,
          (map) => handleUpdateBuilding({ groupOverrides: map }),
          false,
          currentBuildingConfig.showGroup ?? true,
          (enabled) => handleUpdateBuilding({ showGroup: enabled })
        )}

        {renderOptionEditor(
          'Interaction Options',
          INTERACTION_OPTIONS.filter((o) => o.id !== null) as OptionBase[],
          currentBuildingConfig.interactionOverrides,
          (map) => handleUpdateBuilding({ interactionOverrides: map }),
          false,
          currentBuildingConfig.showInteraction ?? true,
          (enabled) => handleUpdateBuilding({ showInteraction: enabled })
        )}
      </Card>
    </div>
  );
};
