import React, { useId } from 'react';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useBuildingSelection } from '@/hooks/useBuildingSelection';
import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';
import { BuildingSelector } from './BuildingSelector';
import { ClockGlobalConfig, BuildingClockDefaults } from '@/types';
import { Toggle } from '@/components/common/Toggle';
import { STANDARD_COLORS } from '@/config/colors';
import { SettingsLabel } from '@/components/common/SettingsLabel';
import { Card } from '@/components/common/Card';
import { TextLinkButton } from '@/components/common/TextLinkButton';
import { handleRadioGroupKeyDown } from '@/components/common/radioGroupKeyNav';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';

interface ClockConfigurationPanelProps {
  config: ClockGlobalConfig;
  onChange: (newConfig: ClockGlobalConfig) => void;
}

const FONT_FAMILY_OPTIONS = [
  { value: 'global', label: 'Inherit (Default)' },
  { value: 'font-sans', label: 'Sans-serif' },
  { value: 'font-mono', label: 'Monospace' },
  { value: 'font-handwritten', label: 'Handwritten' },
];

const CLOCK_STYLE_OPTIONS: {
  value: NonNullable<BuildingClockDefaults['clockStyle']>;
  label: string;
}[] = [
  { value: 'modern', label: 'Modern' },
  { value: 'lcd', label: 'LCD' },
  { value: 'minimal', label: 'Minimal' },
];

export const ClockConfigurationPanel: React.FC<
  ClockConfigurationPanelProps
> = ({ config, onChange }) => {
  const BUILDINGS = useAdminBuildings();
  const [selectedBuildingId, setSelectedBuildingId] =
    useBuildingSelection(BUILDINGS);
  const fontFamilyLabelId = useId();
  const clockStyleLabelId = useId();
  const themeColorLabelId = useId();
  // useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.
  const canonicalId = canonicalBuildingId(selectedBuildingId);

  const buildingDefaults = canonicalizeBuildingKeyedRecord(
    config.buildingDefaults ?? {}
  );
  const currentBuildingConfig: BuildingClockDefaults = buildingDefaults[
    canonicalId
  ] ?? {
    buildingId: canonicalId,
  };

  const handleUpdateBuilding = (updates: Partial<BuildingClockDefaults>) => {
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

  return (
    <div className="space-y-6">
      {/* Building Selector */}
      <div>
        <SettingsLabel>Configure Building Clock Defaults</SettingsLabel>
        <BuildingSelector
          selectedId={selectedBuildingId}
          onSelect={setSelectedBuildingId}
        />
      </div>

      <Card rounded="xl" shadow="none" className="bg-slate-50 space-y-4">
        {/* 24-hour format toggle */}
        <div className="flex items-center justify-between p-2 bg-white rounded-lg border border-slate-200">
          <div>
            <span className="text-xxs font-bold text-slate-700 block">
              24-Hour Format
            </span>
            <span className="text-xxs text-slate-400">Widget default: On</span>
          </div>
          <Toggle
            label="24-Hour Format"
            checked={currentBuildingConfig.format24 ?? true}
            onChange={(checked) => handleUpdateBuilding({ format24: checked })}
            size="xs"
            showLabels={false}
            anchor={tourFieldAttr(
              'admin.widget-config.field',
              'clock',
              'format24'
            )}
          />
        </div>

        {/* Font Family */}
        <div>
          <SettingsLabel as="span" id={fontFamilyLabelId} className="mb-1">
            Default Font Family
          </SettingsLabel>
          <div
            className="flex bg-white rounded-lg border border-slate-200 p-1 gap-1"
            role="radiogroup"
            aria-labelledby={fontFamilyLabelId}
            onKeyDown={(e) =>
              handleRadioGroupKeyDown(e, FONT_FAMILY_OPTIONS, (opt) =>
                handleUpdateBuilding({ fontFamily: opt.value })
              )
            }
          >
            {FONT_FAMILY_OPTIONS.map((opt) => {
              const checked =
                (currentBuildingConfig.fontFamily ?? 'global') === opt.value;
              return (
                <button
                  key={opt.value}
                  {...tourFieldAttr(
                    'admin.widget-config.field',
                    'clock',
                    `fontFamily-${opt.value}`
                  )}
                  role="radio"
                  aria-checked={checked}
                  tabIndex={checked ? 0 : -1}
                  onClick={() =>
                    handleUpdateBuilding({ fontFamily: opt.value })
                  }
                  className={`flex-1 py-1.5 text-xxs font-bold rounded transition-colors ${
                    checked
                      ? 'bg-brand-blue-primary text-white shadow-xs'
                      : 'text-slate-500 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Theme Color */}
        <div>
          <SettingsLabel as="span" id={themeColorLabelId} className="mb-1">
            Default Theme Color
          </SettingsLabel>
          <div
            className="flex items-center gap-3"
            role="group"
            aria-labelledby={themeColorLabelId}
          >
            <input
              type="color"
              {...tourFieldAttr(
                'admin.widget-config.field',
                'clock',
                'themeColorPicker'
              )}
              value={currentBuildingConfig.themeColor ?? STANDARD_COLORS.slate}
              onChange={(e) =>
                handleUpdateBuilding({ themeColor: e.target.value })
              }
              className="w-10 h-8 rounded-sm border border-slate-200 cursor-pointer p-0.5 bg-white"
              title="Pick theme color"
            />
            <input
              type="text"
              {...tourFieldAttr(
                'admin.widget-config.field',
                'clock',
                'themeColor'
              )}
              value={currentBuildingConfig.themeColor ?? ''}
              onChange={(e) =>
                handleUpdateBuilding({
                  themeColor: e.target.value || undefined,
                })
              }
              placeholder="#ffffff"
              className="flex-1 px-2 py-1.5 text-xs font-mono border border-slate-200 rounded-sm focus:ring-1 focus:ring-brand-blue-primary outline-hidden"
            />
            {currentBuildingConfig.themeColor && (
              <TextLinkButton
                anchor={tourTypeAttr('admin.widget-config.remove', 'clock')}
                onClick={() => handleUpdateBuilding({ themeColor: undefined })}
                tone="danger-hover"
                size="xxs"
              >
                Clear
              </TextLinkButton>
            )}
          </div>
        </div>

        {/* Clock Style */}
        <div>
          <SettingsLabel as="span" id={clockStyleLabelId} className="mb-1">
            Default Display Style
          </SettingsLabel>
          <div
            className="flex bg-white rounded-lg border border-slate-200 p-1 gap-1"
            role="radiogroup"
            aria-labelledby={clockStyleLabelId}
            onKeyDown={(e) =>
              handleRadioGroupKeyDown(e, CLOCK_STYLE_OPTIONS, (opt) =>
                handleUpdateBuilding({ clockStyle: opt.value })
              )
            }
          >
            {CLOCK_STYLE_OPTIONS.map((opt) => {
              const checked =
                (currentBuildingConfig.clockStyle ?? 'modern') === opt.value;
              return (
                <button
                  key={opt.value}
                  {...tourFieldAttr(
                    'admin.widget-config.field',
                    'clock',
                    `clockStyle-${opt.value}`
                  )}
                  role="radio"
                  aria-checked={checked}
                  tabIndex={checked ? 0 : -1}
                  onClick={() =>
                    handleUpdateBuilding({ clockStyle: opt.value })
                  }
                  className={`flex-1 py-1.5 text-xxs font-bold rounded transition-colors ${
                    checked
                      ? 'bg-brand-blue-primary text-white shadow-xs'
                      : 'text-slate-500 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Glow */}
        <div className="flex items-center justify-between p-2 bg-white rounded-lg border border-slate-200">
          <div>
            <span className="text-xxs font-bold text-slate-700 block">
              Glow Effect
            </span>
            <span className="text-xxs text-slate-400">Widget default: Off</span>
          </div>
          <Toggle
            label="Glow Effect"
            checked={currentBuildingConfig.glow ?? false}
            onChange={(checked) => handleUpdateBuilding({ glow: checked })}
            size="xs"
            showLabels={false}
            anchor={tourFieldAttr('admin.widget-config.field', 'clock', 'glow')}
          />
        </div>
      </Card>
    </div>
  );
};
