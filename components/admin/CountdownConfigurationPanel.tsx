import React from 'react';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useBuildingSelection } from '@/hooks/useBuildingSelection';
import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';
import { BuildingSelector } from './BuildingSelector';
import { CountdownGlobalConfig, BuildingCountdownDefaults } from '@/types';
import { Toggle } from '@/components/common/Toggle';
import { tourFieldAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';

interface CountdownConfigurationPanelProps {
  config: CountdownGlobalConfig;
  onChange: (newConfig: CountdownGlobalConfig) => void;
}

export const CountdownConfigurationPanel: React.FC<
  CountdownConfigurationPanelProps
> = ({ config, onChange }) => {
  const BUILDINGS = useAdminBuildings();
  const [selectedBuildingId, setSelectedBuildingId] =
    useBuildingSelection(BUILDINGS);
  // useAdminBuildings() can hand back a legacy long-form id (e.g.
  // `orono-high-school`) when an org's building doc predates the short-id
  // migration, so buildingDefaults reads/writes must key off the canonical id.
  const canonicalId = canonicalBuildingId(selectedBuildingId);

  const buildingDefaults = canonicalizeBuildingKeyedRecord(
    config.buildingDefaults ?? {}
  );
  const currentBuildingConfig: BuildingCountdownDefaults = buildingDefaults[
    canonicalId
  ] ?? {
    buildingId: canonicalId,
  };

  const handleUpdateBuilding = (
    updates: Partial<BuildingCountdownDefaults>
  ) => {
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

  const parseLocalDateInput = (value: string) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return null;
    const [, yearString, monthString, dayString] = match;
    const year = Number(yearString);
    const month = Number(monthString);
    const day = Number(dayString);
    const date = new Date(year, month - 1, day, 12);
    if (
      Number.isNaN(date.getTime()) ||
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day
    ) {
      return null;
    }
    return date;
  };

  // Convert stored date values to YYYY-MM-DD for date inputs using local time
  const formatDateForInput = (storedValue?: string) => {
    if (!storedValue) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(storedValue)) return storedValue;
    const date = new Date(storedValue);
    if (Number.isNaN(date.getTime())) return '';
    return storedValue.split('T')[0];
  };

  const handleDateChange = (
    field: 'startDate' | 'eventDate',
    value: string
  ) => {
    if (!value) {
      handleUpdateBuilding(
        field === 'startDate'
          ? { startDate: undefined }
          : { eventDate: undefined }
      );
      return;
    }

    const date = parseLocalDateInput(value);
    if (!date) return;

    handleUpdateBuilding(
      field === 'startDate'
        ? { startDate: date.toISOString() }
        : { eventDate: date.toISOString() }
    );
  };

  return (
    <div className="space-y-6">
      {/* Building Selector */}
      <div>
        <label className="text-xxs font-bold text-slate-500 uppercase mb-2 block">
          Configure Building Defaults
        </label>
        <BuildingSelector
          selectedId={selectedBuildingId}
          onSelect={setSelectedBuildingId}
        />
      </div>

      <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 space-y-5">
        <h3 className="text-sm font-black text-slate-700 uppercase tracking-widest border-b border-slate-200 pb-2">
          Countdown Settings
        </h3>

        <div>
          <SectionLabel size="xs" tracking="wider" tone="secondary" space="xs">
            Event Title
          </SectionLabel>
          <input
            type="text"
            {...tourFieldAttr(
              'admin.widget-config.field',
              'countdown',
              'title'
            )}
            value={currentBuildingConfig.title ?? ''}
            onChange={(e) => handleUpdateBuilding({ title: e.target.value })}
            className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-brand-blue-primary outline-hidden font-bold"
            placeholder="e.g. Summer Break"
          />
        </div>

        <div className="flex space-x-4">
          <div className="flex-1">
            <SectionLabel
              size="xs"
              tracking="wider"
              tone="secondary"
              space="xs"
            >
              Start Date
            </SectionLabel>
            <input
              type="date"
              {...tourFieldAttr(
                'admin.widget-config.field',
                'countdown',
                'startDate'
              )}
              value={formatDateForInput(currentBuildingConfig.startDate)}
              onChange={(e) => handleDateChange('startDate', e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-brand-blue-primary outline-hidden font-bold bg-white"
            />
          </div>
          <div className="flex-1">
            <SectionLabel
              size="xs"
              tracking="wider"
              tone="secondary"
              space="xs"
            >
              Event Date
            </SectionLabel>
            <input
              type="date"
              {...tourFieldAttr(
                'admin.widget-config.field',
                'countdown',
                'eventDate'
              )}
              value={formatDateForInput(currentBuildingConfig.eventDate)}
              onChange={(e) => handleDateChange('eventDate', e.target.value)}
              className="w-full px-3 py-1.5 text-xs border border-slate-200 rounded-xl focus:ring-2 focus:ring-brand-blue-primary outline-hidden font-bold bg-white"
            />
          </div>
        </div>

        <div>
          <SectionLabel size="xs" tracking="wider" tone="secondary" space="md">
            View Mode
          </SectionLabel>
          <div className="flex bg-white p-1 rounded-xl border border-slate-200">
            <button
              {...tourFieldAttr(
                'admin.widget-config.field',
                'countdown',
                'viewMode-number'
              )}
              onClick={() => handleUpdateBuilding({ viewMode: 'number' })}
              className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-colors ${
                currentBuildingConfig.viewMode === 'number' ||
                !currentBuildingConfig.viewMode
                  ? 'bg-brand-blue-primary text-white shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Number
            </button>
            <button
              {...tourFieldAttr(
                'admin.widget-config.field',
                'countdown',
                'viewMode-grid'
              )}
              onClick={() => handleUpdateBuilding({ viewMode: 'grid' })}
              className={`flex-1 py-1.5 text-xs font-bold rounded-lg transition-colors ${
                currentBuildingConfig.viewMode === 'grid'
                  ? 'bg-brand-blue-primary text-white shadow-sm'
                  : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Grid
            </button>
          </div>
        </div>

        <div className="space-y-3 pt-4 border-t border-slate-200">
          <div className="flex items-center justify-between">
            <button
              // no-tour-anchor: label text for the anchored switch beside it
              type="button"
              className="text-sm font-bold text-slate-700 cursor-pointer text-left"
              onClick={() =>
                handleUpdateBuilding({
                  includeWeekends: !(
                    currentBuildingConfig.includeWeekends ?? true
                  ),
                })
              }
            >
              Include weekends
            </button>
            <Toggle
              label="Include weekends"
              checked={currentBuildingConfig.includeWeekends ?? true}
              onChange={(checked) =>
                handleUpdateBuilding({ includeWeekends: checked })
              }
              anchor={tourFieldAttr(
                'admin.widget-config.field',
                'countdown',
                'includeWeekends'
              )}
            />
          </div>
          <div className="flex items-center justify-between">
            <button
              // no-tour-anchor: label text for the anchored switch beside it
              type="button"
              className="text-sm font-bold text-slate-700 cursor-pointer text-left"
              onClick={() =>
                handleUpdateBuilding({
                  countToday: !(currentBuildingConfig.countToday ?? false),
                })
              }
            >
              Count today
            </button>
            <Toggle
              label="Count today"
              checked={currentBuildingConfig.countToday ?? false}
              onChange={(checked) =>
                handleUpdateBuilding({ countToday: checked })
              }
              anchor={tourFieldAttr(
                'admin.widget-config.field',
                'countdown',
                'countToday'
              )}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
