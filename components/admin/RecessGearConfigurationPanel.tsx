import React, { useId } from 'react';
import { TextField } from '@/components/common/TextField';
import { Plus, Info, Trash2 } from 'lucide-react';
import { RecessGearGlobalConfig, RecessGearTemperatureRange } from '@/types';
import { SettingsRow } from '@/components/common/SettingsRow';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { ImagePicker } from '@/components/common/imagePicker/ImagePicker';
import { DraftNumberField } from './DraftNumberField';
import { Select } from '@/components/common/Select';

export interface RecessGearConfigurationPanelProps {
  uploadWeatherImage?: (rangeId: string, file: File) => Promise<string>;
  config: Record<string, unknown>;
  onChange: (newConfig: Record<string, unknown>) => void;
}

export const RecessGearConfigurationPanel: React.FC<
  RecessGearConfigurationPanelProps
> = ({ config: rawConfig, onChange, uploadWeatherImage }) => {
  const fieldId = useId();
  const config = (rawConfig ?? {
    fetchingStrategy: 'client',
    updateFrequencyMinutes: 15,
    temperatureRanges: [],
  }) as unknown as RecessGearGlobalConfig;

  const addRange = () => {
    const newRange: RecessGearTemperatureRange = {
      id: crypto.randomUUID(),
      min: 0,
      max: 100,
      label: 'New Item',
      category: 'clothing',
    };
    onChange({
      ...config,
      temperatureRanges: [...(config.temperatureRanges ?? []), newRange],
    });
  };

  const updateRange = (
    rangeId: string,
    updates: Partial<RecessGearTemperatureRange>
  ) => {
    const ranges = config.temperatureRanges ?? [];
    onChange({
      ...config,
      temperatureRanges: ranges.map((r) =>
        r.id === rangeId ? { ...r, ...updates } : r
      ),
    });
  };

  const removeRange = (rangeId: string) => {
    const ranges = config.temperatureRanges ?? [];
    onChange({
      ...config,
      temperatureRanges: ranges.filter((r) => r.id !== rangeId),
    });
  };

  return (
    <div className="space-y-4">
      <div>
        <span
          id={`${fieldId}-weather-fetching-strategy`}
          className="text-xxs font-bold text-slate-500 uppercase mb-1 block"
        >
          Weather Fetching Strategy
        </span>
        <div
          role="group"
          aria-labelledby={`${fieldId}-weather-fetching-strategy`}
          className="flex bg-white rounded-lg border border-slate-200 p-1"
        >
          <button
            {...tourFieldAttr(
              'admin.widget-config.field',
              'recessGear',
              'fetchingStrategy-client'
            )}
            onClick={() =>
              onChange({
                ...config,
                fetchingStrategy: 'client',
              })
            }
            title="Each teacher fetches weather directly. Uses more API calls."
            aria-pressed={
              config.fetchingStrategy === 'client' || !config.fetchingStrategy
            }
            className={`flex-1 py-1.5 text-xxs font-bold rounded transition-colors ${
              config.fetchingStrategy === 'client' || !config.fetchingStrategy
                ? 'bg-brand-blue-primary text-white shadow-xs'
                : 'text-slate-500 hover:bg-slate-50'
            }`}
          >
            Client (Direct)
          </button>
          <button
            {...tourFieldAttr(
              'admin.widget-config.field',
              'recessGear',
              'fetchingStrategy-admin_proxy'
            )}
            onClick={() =>
              onChange({
                ...config,
                fetchingStrategy: 'admin_proxy',
              })
            }
            title="Fetched once for all teachers. Saves API calls."
            aria-pressed={config.fetchingStrategy === 'admin_proxy'}
            className={`flex-1 py-1.5 text-xxs font-bold rounded transition-colors ${
              config.fetchingStrategy === 'admin_proxy'
                ? 'bg-brand-blue-primary text-white shadow-xs'
                : 'text-slate-500 hover:bg-slate-50'
            }`}
          >
            Admin Proxy
          </button>
        </div>
      </div>

      {config.fetchingStrategy === 'admin_proxy' && (
        <div className="space-y-4 p-3 bg-slate-50 rounded-lg border border-slate-200">
          <div>
            <span
              id={`${fieldId}-weather-data-source`}
              className="text-xxs font-bold text-slate-500 uppercase mb-1 block"
            >
              Weather Data Source
            </span>
            <div
              role="group"
              aria-labelledby={`${fieldId}-weather-data-source`}
              className="flex bg-white rounded-lg border border-slate-200 p-1"
            >
              <button
                {...tourFieldAttr(
                  'admin.widget-config.field',
                  'recessGear',
                  'source-openweather'
                )}
                onClick={() =>
                  onChange({
                    ...config,
                    source: 'openweather',
                  })
                }
                aria-pressed={config.source === 'openweather' || !config.source}
                className={`flex-1 py-1.5 text-xxs font-bold rounded transition-colors ${
                  config.source === 'openweather' || !config.source
                    ? 'bg-brand-blue-primary text-white shadow-xs'
                    : 'text-slate-500 hover:bg-slate-50'
                }`}
              >
                OpenWeather
              </button>
              <button
                {...tourFieldAttr(
                  'admin.widget-config.field',
                  'recessGear',
                  'source-earth_networks'
                )}
                onClick={() =>
                  onChange({
                    ...config,
                    source: 'earth_networks',
                  })
                }
                aria-pressed={config.source === 'earth_networks'}
                className={`flex-1 py-1.5 text-xxs font-bold rounded transition-colors ${
                  config.source === 'earth_networks'
                    ? 'bg-brand-blue-primary text-white shadow-xs'
                    : 'text-slate-500 hover:bg-slate-50'
                }`}
              >
                Earth Networks
              </button>
            </div>
            {config.source === 'earth_networks' && (
              <div className="mt-2 p-2 bg-amber-50 rounded-lg border border-amber-200">
                <div className="flex gap-2">
                  <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <p className="text-xxs text-amber-800 leading-tight">
                    Requires valid Earth Networks API credentials in Firebase
                    config.
                  </p>
                </div>
              </div>
            )}
          </div>

          {(config.source === 'openweather' || !config.source) && (
            <div>
              <label
                htmlFor={`${fieldId}-city-optional`}
                className="text-xxs font-bold text-slate-500 uppercase mb-1 block"
              >
                City (Optional)
              </label>
              <TextField
                id={`${fieldId}-city-optional`}
                anchor={tourFieldAttr(
                  'admin.widget-config.field',
                  'recessGear',
                  'city'
                )}
                placeholder="Default: Local Station"
                value={config.city ?? ''}
                onChange={(v) => onChange({ ...config, city: v })}
                size="xs"
              />
            </div>
          )}

          <div>
            <label
              htmlFor={`${fieldId}-update-frequency-minutes`}
              className="text-xxs font-bold text-slate-500 uppercase mb-1 block"
            >
              Update Frequency (Minutes)
            </label>
            <DraftNumberField
              id={`${fieldId}-update-frequency-minutes`}
              {...tourFieldAttr(
                'admin.widget-config.field',
                'recessGear',
                'updateFrequencyMinutes'
              )}
              min="5"
              max="1440"
              value={config.updateFrequencyMinutes ?? 15}
              onCommit={(val) =>
                onChange({ ...config, updateFrequencyMinutes: val })
              }
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg outline-hidden focus:border-brand-blue-primary"
            />
            <p className="text-xxs text-slate-500 mt-1">
              Default 15, minimum 5.
            </p>
          </div>
        </div>
      )}

      <SettingsRow
        className="p-3 bg-slate-50 rounded-lg border border-slate-200"
        labelClassName="text-xs font-bold text-slate-700"
        label='Use "Feels Like"'
        ariaLabel="Use Feels Like"
        hint="Calculate gear based on wind chill / heat index"
        toggle={{
          checked: config.useFeelsLike ?? false,
          onChange: (checked) => onChange({ ...config, useFeelsLike: checked }),
          size: 'xs',
          showLabels: false,
          anchor: tourFieldAttr(
            'admin.widget-config.field',
            'recessGear',
            'useFeelsLike'
          ),
        }}
      />

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <label className="text-xs font-bold text-slate-700 uppercase">
            Recess Gear Items
          </label>
          <button
            {...tourTypeAttr('admin.widget-config.add', 'recessGear')}
            onClick={addRange}
            className="flex items-center gap-1 text-xs font-bold text-brand-blue-primary hover:bg-brand-blue-primary/10 px-2 py-1 rounded-sm transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Item
          </button>
        </div>

        <div className="space-y-3">
          {(config.temperatureRanges ?? []).map((range) => (
            <div
              key={range.id}
              className="p-3 bg-white border border-slate-200 rounded-lg space-y-3"
            >
              <div className="flex items-center gap-2 flex-wrap">
                <Select
                  anchor={tourFieldAttr(
                    'admin.widget-config.field',
                    'recessGear',
                    `rangeType-${range.id}`
                  )}
                  value={range.type ?? 'range'}
                  onChange={(next) =>
                    updateRange(range.id, {
                      type: next,
                    })
                  }
                  size="xs"
                  className="w-auto"
                >
                  <option value="range">Range</option>
                  <option value="above">Above</option>
                  <option value="below">Below</option>
                </Select>

                {(range.type === 'range' || !range.type) && (
                  <>
                    <DraftNumberField
                      {...tourFieldAttr(
                        'admin.widget-config.field',
                        'recessGear',
                        `rangeMin-${range.id}`
                      )}
                      placeholder="Min"
                      value={range.min}
                      onCommit={(val) => updateRange(range.id, { min: val })}
                      className="w-14 px-1.5 py-1 text-xs border border-slate-200 rounded-sm text-center"
                      title="Min Temp"
                    />
                    <span className="text-slate-400 text-xs">-</span>
                    <DraftNumberField
                      {...tourFieldAttr(
                        'admin.widget-config.field',
                        'recessGear',
                        `rangeMax-${range.id}`
                      )}
                      placeholder="Max"
                      value={range.max}
                      onCommit={(val) => updateRange(range.id, { max: val })}
                      className="w-14 px-1.5 py-1 text-xs border border-slate-200 rounded-sm text-center"
                      title="Max Temp"
                    />
                  </>
                )}

                {range.type === 'above' && (
                  <div className="flex items-center gap-2 flex-1">
                    <span className="text-xxs font-bold text-slate-500 uppercase">
                      Above
                    </span>
                    <DraftNumberField
                      {...tourFieldAttr(
                        'admin.widget-config.field',
                        'recessGear',
                        `rangeAbove-${range.id}`
                      )}
                      placeholder="Temp"
                      value={range.min}
                      onCommit={(val) => updateRange(range.id, { min: val })}
                      className="w-14 px-1.5 py-1 text-xs border border-slate-200 rounded-sm text-center"
                    />
                  </div>
                )}

                {range.type === 'below' && (
                  <div className="flex items-center gap-2 flex-1">
                    <span className="text-xxs font-bold text-slate-500 uppercase">
                      Below
                    </span>
                    <DraftNumberField
                      {...tourFieldAttr(
                        'admin.widget-config.field',
                        'recessGear',
                        `rangeBelow-${range.id}`
                      )}
                      placeholder="Temp"
                      value={range.max}
                      onCommit={(val) => updateRange(range.id, { max: val })}
                      className="w-14 px-1.5 py-1 text-xs border border-slate-200 rounded-sm text-center"
                    />
                  </div>
                )}

                <Select
                  anchor={tourFieldAttr(
                    'admin.widget-config.field',
                    'recessGear',
                    `rangeCategory-${range.id}`
                  )}
                  value={range.category}
                  onChange={(next) =>
                    updateRange(range.id, {
                      category: next,
                    })
                  }
                  size="xs"
                  className="w-auto"
                >
                  <option value="clothing">Clothing</option>
                  <option value="footwear">Footwear</option>
                  <option value="accessory">Accessory</option>
                </Select>

                <div className="flex-1" />
                <button
                  aria-label="Remove range"
                  {...tourFieldAttr(
                    'admin.widget-config.field',
                    'recessGear',
                    `remove-${range.id}`
                  )}
                  onClick={() => removeRange(range.id)}
                  className="text-red-500 hover:text-red-700 p-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <TextField
                  anchor={tourFieldAttr(
                    'admin.widget-config.field',
                    'recessGear',
                    `rangeLabel-${range.id}`
                  )}
                  placeholder="Gear Label (e.g. Winter Coat)..."
                  value={range.label}
                  onChange={(v) => updateRange(range.id, { label: v })}
                  size="xs"
                  className="flex-1"
                />
                <TextField
                  anchor={tourFieldAttr(
                    'admin.widget-config.field',
                    'recessGear',
                    `rangeIcon-${range.id}`
                  )}
                  placeholder="Emoji Icon..."
                  value={range.icon ?? ''}
                  onChange={(v) => updateRange(range.id, { icon: v })}
                  size="xs"
                  align="center"
                  className="w-20"
                />
              </div>

              <ImagePicker
                value={range.imageUrl}
                pasteScope="element"
                tourScope={{
                  type: 'recessGear',
                  field: `rangeImage-${range.id}`,
                }}
                tourOverrides={{
                  remove: tourFieldAttr(
                    'admin.widget-config.field',
                    'recessGear',
                    `clearImage-${range.id}`
                  ),
                }}
                upload={(file) => {
                  if (!uploadWeatherImage)
                    throw new Error('Upload function not provided');
                  return uploadWeatherImage(range.id, file);
                }}
                onChange={(url) => updateRange(range.id, { imageUrl: url })}
                onRemove={() => updateRange(range.id, { imageUrl: undefined })}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
