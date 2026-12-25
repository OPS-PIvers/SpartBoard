import React, { useId } from 'react';
import { useBuildingDefaults } from '@/hooks/useBuildingDefaults';
import { tourFieldAttr } from '@/config/tourAnchors';
import { BuildingSelector } from './BuildingSelector';
import { DraftNumberField } from './DraftNumberField';
import { TimeToolGlobalConfig } from '@/types';
import { SettingsLabel } from '@/components/common/SettingsLabel';
import { handleRadioGroupKeyDown } from '@/components/common/radioGroupKeyNav';
import { Card } from '@/components/common/Card';
import { WIDGET_PALETTE } from '@/config/colors';
import { FONTS } from '@/config/fonts';
import {
  TIME_TOOL_MODES,
  TIME_TOOL_VISUAL_TYPES,
  TIME_TOOL_SOUNDS,
  TIME_TOOL_CLOCK_STYLES,
  TIME_TOOL_MAX_DURATION_SECONDS,
  type TimeToolMode,
  type TimeToolVisualType,
  type TimeToolClockStyle,
} from '@/config/timeTool';
import { Checkbox } from '@/components/common/Checkbox';

import { TextLinkButton } from '@/components/common/TextLinkButton';
import { Select } from '@/components/common/Select';
interface TimeToolConfigurationPanelProps {
  config: TimeToolGlobalConfig;
  onChange: (newConfig: TimeToolGlobalConfig) => void;
}

const TRAFFIC_COLORS = [
  { value: null, label: 'None' },
  { value: 'green', label: 'Green' },
  { value: 'yellow', label: 'Yellow' },
  { value: 'red', label: 'Red' },
] as const;

const COLOR_CLASSES: Record<string, string> = {
  green: 'bg-green-700 text-white border-green-700',
  yellow: 'bg-yellow-400 text-white border-yellow-400',
  red: 'bg-red-500 text-white border-red-500',
};

const MODE_LABELS: Record<TimeToolMode, string> = {
  timer: 'Timer',
  stopwatch: 'Stopwatch',
};
const MODES = TIME_TOOL_MODES.map((value) => ({
  value,
  label: MODE_LABELS[value],
}));

const VISUAL_TYPE_LABELS: Record<TimeToolVisualType, string> = {
  digital: 'Digital',
  visual: 'Visual Ring',
};
const VISUAL_TYPES = TIME_TOOL_VISUAL_TYPES.map((value) => ({
  value,
  label: VISUAL_TYPE_LABELS[value],
}));

const SOUNDS = TIME_TOOL_SOUNDS;

const CLOCK_STYLE_LABELS: Record<TimeToolClockStyle, string> = {
  modern: 'Modern',
  lcd: 'LCD',
  minimal: 'Minimal',
};
const CLOCK_STYLES = TIME_TOOL_CLOCK_STYLES.map((value) => ({
  value,
  label: CLOCK_STYLE_LABELS[value],
}));

const pillClasses = (active: boolean) =>
  `flex-1 py-1.5 text-xxs font-bold rounded-lg border transition-colors ${
    active
      ? 'bg-brand-blue-primary text-white border-brand-blue-primary shadow-xs'
      : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
  }`;

const SOUND_OPTIONS = SOUNDS.map((value) => ({ value, label: value }));

function RadioPills<V extends string>({
  label,
  field,
  options,
  value,
  onSelect,
}: {
  label: string;
  field: string;
  options: readonly { value: V; label: string }[];
  value: V;
  onSelect: (value: V) => void;
}) {
  const labelId = useId();
  return (
    <div>
      <SettingsLabel as="span" id={labelId} className="mb-1">
        {label}
      </SettingsLabel>
      <div
        className="flex gap-1.5"
        role="radiogroup"
        aria-labelledby={labelId}
        onKeyDown={(e) =>
          handleRadioGroupKeyDown(e, options, (option) =>
            onSelect(option.value)
          )
        }
      >
        {options.map((option) => (
          <button
            key={option.value}
            {...tourFieldAttr(
              'admin.widget-config.field',
              'time-tool',
              `${field}-${option.value}`
            )}
            role="radio"
            aria-checked={value === option.value}
            tabIndex={value === option.value ? 0 : -1}
            onClick={() => onSelect(option.value)}
            className={pillClasses(value === option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export const TimeToolConfigurationPanel: React.FC<
  TimeToolConfigurationPanelProps
> = ({ config, onChange }) => {
  const accentColorLabelId = useId();
  const trafficLightColorLabelId = useId();
  const defaultDurationLabelId = useId();
  const defaultFontSelectId = useId();

  const {
    selectedBuildingId,
    setSelectedBuildingId,
    current: currentBuildingConfig,
    update: handleUpdateBuilding,
  } = useBuildingDefaults(config, onChange, (buildingId) => ({
    buildingId,
  }));
  const hasThemeColorSelected = WIDGET_PALETTE.some(
    (c) => c === currentBuildingConfig.themeColor
  );

  const durationSeconds = currentBuildingConfig.duration ?? 600;
  const durationMinutes = Math.floor(durationSeconds / 60);
  const durationRemainingSeconds = durationSeconds % 60;

  const handleDurationChange = (minutes: number, seconds: number) => {
    const total = Math.min(
      TIME_TOOL_MAX_DURATION_SECONDS,
      Math.max(0, minutes * 60 + seconds)
    );
    handleUpdateBuilding({ duration: total });
  };

  return (
    <div className="space-y-6">
      {/* Building Selector */}
      <div>
        <SettingsLabel>Configure Building Timer Defaults</SettingsLabel>
        <BuildingSelector
          selectedId={selectedBuildingId}
          onSelect={setSelectedBuildingId}
        />
      </div>

      <Card rounded="xl" shadow="none" className="bg-slate-50 space-y-4">
        {/* Default Duration */}
        <div>
          <SettingsLabel as="span" id={defaultDurationLabelId} className="mb-1">
            Default Timer Duration
          </SettingsLabel>
          <div
            className="flex items-center gap-2"
            role="group"
            aria-labelledby={defaultDurationLabelId}
          >
            <div className="flex items-center gap-1">
              <DraftNumberField
                {...tourFieldAttr(
                  'admin.widget-config.field',
                  'time-tool',
                  'durationMinutes'
                )}
                min="0"
                max="999"
                value={durationMinutes}
                onCommit={(n) =>
                  handleDurationChange(Math.trunc(n), durationRemainingSeconds)
                }
                className="w-16 px-2 py-1.5 text-xs text-center border border-slate-200 rounded-sm focus:ring-1 focus:ring-brand-blue-primary outline-hidden"
              />
              <span className="text-xxs text-slate-500 font-bold">min</span>
            </div>
            <span className="text-slate-400">:</span>
            <div className="flex items-center gap-1">
              <DraftNumberField
                {...tourFieldAttr(
                  'admin.widget-config.field',
                  'time-tool',
                  'durationSeconds'
                )}
                min="0"
                max="59"
                value={durationRemainingSeconds}
                onCommit={(n) =>
                  handleDurationChange(
                    durationMinutes,
                    Math.min(59, Math.trunc(n))
                  )
                }
                className="w-16 px-2 py-1.5 text-xs text-center border border-slate-200 rounded-sm focus:ring-1 focus:ring-brand-blue-primary outline-hidden"
              />
              <span className="text-xxs text-slate-500 font-bold">sec</span>
            </div>
            <span className="text-xxs text-slate-500 ml-1">
              ({durationSeconds}s total)
            </span>
          </div>
        </div>

        <RadioPills
          label="Default Mode"
          field="mode"
          options={MODES}
          value={currentBuildingConfig.mode ?? 'timer'}
          onSelect={(mode) => handleUpdateBuilding({ mode })}
        />

        <RadioPills
          label="Display Style"
          field="visualType"
          options={VISUAL_TYPES}
          value={currentBuildingConfig.visualType ?? 'digital'}
          onSelect={(visualType) => handleUpdateBuilding({ visualType })}
        />

        <RadioPills
          label="Number Style"
          field="clockStyle"
          options={CLOCK_STYLES}
          value={currentBuildingConfig.clockStyle ?? 'modern'}
          onSelect={(clockStyle) => handleUpdateBuilding({ clockStyle })}
        />

        <RadioPills
          label="Default Alert Sound"
          field="selectedSound"
          options={SOUND_OPTIONS}
          value={currentBuildingConfig.selectedSound ?? 'Gong'}
          onSelect={(selectedSound) => handleUpdateBuilding({ selectedSound })}
        />

        {/* Theme Color & Glow */}
        <div className="flex items-end justify-between gap-4">
          <div className="flex-1">
            <SettingsLabel as="span" id={accentColorLabelId} className="mb-1">
              Accent Color
            </SettingsLabel>
            <div
              className="flex gap-1.5"
              role="radiogroup"
              aria-labelledby={accentColorLabelId}
              onKeyDown={(e) =>
                handleRadioGroupKeyDown(e, WIDGET_PALETTE, (color) =>
                  handleUpdateBuilding({ themeColor: color })
                )
              }
            >
              {WIDGET_PALETTE.map((color, idx) => {
                const checked = currentBuildingConfig.themeColor === color;
                const tabbable =
                  checked || (!hasThemeColorSelected && idx === 0);
                return (
                  <button
                    key={color}
                    {...tourFieldAttr(
                      'admin.widget-config.field',
                      'time-tool',
                      `themeColor-${color}`
                    )}
                    role="radio"
                    aria-checked={checked}
                    tabIndex={tabbable ? 0 : -1}
                    onClick={() => handleUpdateBuilding({ themeColor: color })}
                    aria-label={`Accent color ${color}`}
                    className={`w-6 h-6 rounded-full border-2 transition-all ${
                      checked
                        ? 'border-slate-800 scale-110 shadow-md'
                        : 'border-transparent hover:scale-105'
                    }`}
                    style={{ backgroundColor: color }}
                  />
                );
              })}
            </div>
            {currentBuildingConfig.themeColor && (
              <TextLinkButton
                onClick={() => handleUpdateBuilding({ themeColor: undefined })}
                anchor={tourFieldAttr(
                  'admin.widget-config.field',
                  'time-tool',
                  'clearThemeColor'
                )}
                tone="danger-hover"
                size="xxs"
                className="mt-1.5"
              >
                Clear accent color
              </TextLinkButton>
            )}
          </div>
          <button
            {...tourFieldAttr('admin.widget-config.field', 'time-tool', 'glow')}
            onClick={() =>
              handleUpdateBuilding({ glow: !currentBuildingConfig.glow })
            }
            aria-pressed={currentBuildingConfig.glow}
            className={`px-3 py-1.5 text-xxs font-bold rounded-lg border transition-colors ${
              currentBuildingConfig.glow
                ? 'bg-amber-100 border-amber-300 text-amber-700'
                : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
            }`}
          >
            Glow
          </button>
        </div>

        {/* Font Family */}
        <div>
          <SettingsLabel className="mb-1" htmlFor={defaultFontSelectId}>
            Default Font
          </SettingsLabel>
          <Select
            id={defaultFontSelectId}
            anchor={tourFieldAttr(
              'admin.widget-config.field',
              'time-tool',
              'fontFamily'
            )}
            value={currentBuildingConfig.fontFamily ?? 'global'}
            onChange={(next) =>
              handleUpdateBuilding({
                fontFamily: next === 'global' ? undefined : next,
              })
            }
            size="sm"
          >
            {FONTS.map((f) => (
              <option key={f.id} value={f.id}>
                {f.id === 'global'
                  ? 'Global (Dashboard default)'
                  : `${f.label} (${f.icon})`}
              </option>
            ))}
          </Select>
        </div>

        {/* Timer End Traffic Light Color */}
        <div>
          <SettingsLabel
            as="span"
            id={trafficLightColorLabelId}
            className="mb-1"
          >
            Timer-End Traffic Light Color
          </SettingsLabel>
          <div
            className="flex gap-1.5"
            role="radiogroup"
            aria-labelledby={trafficLightColorLabelId}
            onKeyDown={(e) =>
              handleRadioGroupKeyDown(e, TRAFFIC_COLORS, ({ value }) =>
                handleUpdateBuilding({ timerEndTrafficColor: value })
              )
            }
          >
            {TRAFFIC_COLORS.map(({ value, label }) => {
              const checked =
                (currentBuildingConfig.timerEndTrafficColor ?? null) === value;
              return (
                <button
                  key={String(value)}
                  {...tourFieldAttr(
                    'admin.widget-config.field',
                    'time-tool',
                    `timerEndTrafficColor-${String(value)}`
                  )}
                  role="radio"
                  aria-checked={checked}
                  tabIndex={checked ? 0 : -1}
                  onClick={() =>
                    handleUpdateBuilding({ timerEndTrafficColor: value })
                  }
                  className={`flex-1 py-1.5 text-xxs font-bold rounded-lg border transition-colors ${
                    checked
                      ? value
                        ? COLOR_CLASSES[value]
                        : 'bg-slate-700 text-white border-slate-700'
                      : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </Card>

      <SettingsLabel>When the timer ends</SettingsLabel>

      <div className="flex items-center justify-between border-b pb-4">
        <div>
          <p
            id="time-tool-trigger-random-label"
            className="font-medium text-slate-800"
          >
            Auto-Pick Random Student
          </p>
        </div>
        <div className="flex items-center">
          <Checkbox
            anchor={tourFieldAttr(
              'admin.widget-config.field',
              'time-tool',
              'timerEndTriggerRandom'
            )}
            ariaLabelledBy="time-tool-trigger-random-label"
            checked={currentBuildingConfig.timerEndTriggerRandom ?? false}
            onChange={(checked) =>
              handleUpdateBuilding({ timerEndTriggerRandom: checked })
            }
          />
        </div>
      </div>

      <div className="flex items-center justify-between border-b pb-4">
        <div>
          <p
            id="time-tool-trigger-nextup-label"
            className="font-medium text-slate-800"
          >
            Auto-Advance Next Up Queue
          </p>
        </div>
        <div className="flex items-center">
          <Checkbox
            anchor={tourFieldAttr(
              'admin.widget-config.field',
              'time-tool',
              'timerEndTriggerNextUp'
            )}
            ariaLabelledBy="time-tool-trigger-nextup-label"
            checked={currentBuildingConfig.timerEndTriggerNextUp ?? false}
            onChange={(checked) =>
              handleUpdateBuilding({ timerEndTriggerNextUp: checked })
            }
          />
        </div>
      </div>

      <div className="flex items-center justify-between pb-2">
        <div>
          <p
            id="time-tool-trigger-stations-label"
            className="font-medium text-slate-800"
          >
            Auto-Rotate Stations
          </p>
        </div>
        <div className="flex items-center">
          <Checkbox
            anchor={tourFieldAttr(
              'admin.widget-config.field',
              'time-tool',
              'timerEndTriggerStationsRotate'
            )}
            ariaLabelledBy="time-tool-trigger-stations-label"
            checked={
              currentBuildingConfig.timerEndTriggerStationsRotate ?? false
            }
            onChange={(checked) =>
              handleUpdateBuilding({
                timerEndTriggerStationsRotate: checked,
              })
            }
          />
        </div>
      </div>
    </div>
  );
};
