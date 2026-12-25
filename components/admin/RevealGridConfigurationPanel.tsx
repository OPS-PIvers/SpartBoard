import React, { useId } from 'react';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useBuildingSelection } from '@/hooks/useBuildingSelection';
import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';
import { BuildingSelector } from './BuildingSelector';
import { RevealGridGlobalConfig } from '@/types';
import { tourFieldAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Select } from '@/components/common/Select';

interface RevealGridConfigurationPanelProps {
  config: Record<string, unknown>;
  onChange: (newConfig: Record<string, unknown>) => void;
}

export const RevealGridConfigurationPanel: React.FC<
  RevealGridConfigurationPanelProps
> = ({ config, onChange }) => {
  const fieldId = useId();
  const BUILDINGS = useAdminBuildings();
  const [activeBuildingId, setActiveBuildingId] =
    useBuildingSelection(BUILDINGS);

  const typedConfig = config as unknown as RevealGridGlobalConfig;
  const canonicalId = canonicalBuildingId(activeBuildingId);
  const buildingDefaults = canonicalizeBuildingKeyedRecord(
    typedConfig.buildingDefaults || {}
  );
  const currentDefaults = buildingDefaults[canonicalId] || {
    buildingId: canonicalId,
  };

  const DEFAULT_COLUMNS = 3;
  const DEFAULT_REVEAL_MODE = 'flip';
  const DEFAULT_CARD_COLOR = '#dbeafe';
  const DEFAULT_CARD_BACK_COLOR = '#dcfce7';

  const updateBuildingDefaults = (updates: Partial<typeof currentDefaults>) => {
    onChange({
      ...typedConfig,
      buildingDefaults: {
        ...buildingDefaults,
        [canonicalId]: {
          ...currentDefaults,
          ...updates,
        },
      },
    });
  };

  return (
    <div className="space-y-6">
      <BuildingSelector
        selectedId={activeBuildingId}
        onSelect={setActiveBuildingId}
      />

      <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 space-y-6">
        <SectionLabel
          as="h3"
          size="sm"
          weight="black"
          tone="strong"
          space="none"
        >
          Default Reveal Grid Settings
        </SectionLabel>

        {/* Columns */}
        <div>
          <span
            id={`${fieldId}-columns`}
            className="block text-xs font-bold text-slate-500 uppercase mb-2"
          >
            Columns
          </span>
          <div
            role="group"
            aria-labelledby={`${fieldId}-columns`}
            className="flex bg-white p-1 rounded-xl border border-slate-200"
          >
            {([2, 3, 4, 5] as const).map((n) => (
              <button
                key={n}
                {...tourFieldAttr(
                  'admin.widget-config.field',
                  'reveal-grid',
                  `columns-${n}`
                )}
                type="button"
                onClick={() => updateBuildingDefaults({ columns: n })}
                aria-pressed={
                  (currentDefaults.columns ?? DEFAULT_COLUMNS) === n
                }
                className={`flex-1 py-1.5 text-xs font-black rounded-lg transition-all ${
                  (currentDefaults.columns ?? DEFAULT_COLUMNS) === n
                    ? 'bg-brand-blue-primary shadow-xs text-white'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>

        {/* Reveal Mode */}
        <div>
          <span
            id={`${fieldId}-reveal-mode`}
            className="block text-xs font-bold text-slate-500 uppercase mb-2"
          >
            Reveal Mode
          </span>
          <div
            role="group"
            aria-labelledby={`${fieldId}-reveal-mode`}
            className="flex bg-white p-1 rounded-xl border border-slate-200"
          >
            {(['flip', 'fade'] as const).map((mode) => (
              <button
                key={mode}
                {...tourFieldAttr(
                  'admin.widget-config.field',
                  'reveal-grid',
                  `revealMode-${mode}`
                )}
                type="button"
                onClick={() => updateBuildingDefaults({ revealMode: mode })}
                aria-pressed={
                  (currentDefaults.revealMode ?? DEFAULT_REVEAL_MODE) === mode
                }
                className={`flex-1 py-1.5 text-xs font-black uppercase rounded-lg transition-all ${
                  (currentDefaults.revealMode ?? DEFAULT_REVEAL_MODE) === mode
                    ? 'bg-brand-blue-primary shadow-xs text-white'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        </div>

        {/* Game Mode */}
        <div>
          <span
            id={`${fieldId}-game-mode`}
            className="block text-xs font-bold text-slate-500 uppercase mb-2"
          >
            Game Mode
          </span>
          <div
            role="group"
            aria-labelledby={`${fieldId}-game-mode`}
            className="flex bg-white p-1 rounded-xl border border-slate-200"
          >
            {(
              [
                { value: false, label: 'Review' },
                { value: true, label: 'Memory' },
              ] as const
            ).map(({ value, label }) => (
              <button
                key={label}
                {...tourFieldAttr(
                  'admin.widget-config.field',
                  'reveal-grid',
                  `gameMode-${label}`
                )}
                type="button"
                onClick={() => updateBuildingDefaults({ isMemoryMode: value })}
                aria-pressed={(currentDefaults.isMemoryMode ?? false) === value}
                className={`flex-1 py-1.5 text-xs font-black uppercase rounded-lg transition-all ${
                  (currentDefaults.isMemoryMode ?? false) === value
                    ? 'bg-brand-blue-primary shadow-xs text-white'
                    : 'text-slate-500 hover:text-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Font Family */}
        <div>
          <label
            htmlFor={`${fieldId}-font-family`}
            className="block text-xs font-bold text-slate-500 uppercase mb-2"
          >
            Font Family
          </label>
          <Select
            id={`${fieldId}-font-family`}
            anchor={tourFieldAttr(
              'admin.widget-config.field',
              'reveal-grid',
              'fontFamily'
            )}
            value={currentDefaults.fontFamily ?? 'global'}
            onChange={(next) =>
              updateBuildingDefaults({
                fontFamily: next === 'global' ? undefined : next,
              })
            }
            size="sm"
          >
            <option value="global">Use Dashboard Default</option>
            <option value="sans">Sans Serif</option>
            <option value="serif">Serif</option>
            <option value="mono">Monospace</option>
            <option value="comic">Comic</option>
            <option value="handwritten">Handwritten</option>
            <option value="rounded">Rounded</option>
            <option value="fun">Fun</option>
            <option value="slab">Slab</option>
            <option value="retro">Retro</option>
            <option value="marker">Marker</option>
          </Select>
        </div>

        {/* Default Card Front Color */}
        <div>
          <label
            htmlFor={`${fieldId}-default-card-front-color`}
            className="block text-xs font-bold text-slate-500 uppercase mb-2"
          >
            Default Card Front Color
          </label>
          <div className="bg-white p-3 rounded-xl border border-slate-200">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-slate-500">
                Applied to all new cards
              </span>
              <span className="text-xs text-slate-500 font-mono">
                {currentDefaults.defaultCardColor ?? DEFAULT_CARD_COLOR}
              </span>
            </div>
            <input
              id={`${fieldId}-default-card-front-color`}
              {...tourFieldAttr(
                'admin.widget-config.field',
                'reveal-grid',
                'defaultCardColor'
              )}
              type="color"
              value={currentDefaults.defaultCardColor ?? DEFAULT_CARD_COLOR}
              onChange={(e) =>
                updateBuildingDefaults({ defaultCardColor: e.target.value })
              }
              className="w-full h-8 rounded-sm cursor-pointer border border-slate-200"
            />
          </div>
        </div>

        {/* Default Card Back Color */}
        <div>
          <label
            htmlFor={`${fieldId}-default-card-back-color`}
            className="block text-xs font-bold text-slate-500 uppercase mb-2"
          >
            Default Card Back Color
          </label>
          <div className="bg-white p-3 rounded-xl border border-slate-200">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs text-slate-500">
                Background color for revealed cards
              </span>
              <span className="text-xs text-slate-500 font-mono">
                {currentDefaults.defaultCardBackColor ??
                  DEFAULT_CARD_BACK_COLOR}
              </span>
            </div>
            <input
              id={`${fieldId}-default-card-back-color`}
              {...tourFieldAttr(
                'admin.widget-config.field',
                'reveal-grid',
                'defaultCardBackColor'
              )}
              type="color"
              value={
                currentDefaults.defaultCardBackColor ?? DEFAULT_CARD_BACK_COLOR
              }
              onChange={(e) =>
                updateBuildingDefaults({ defaultCardBackColor: e.target.value })
              }
              className="w-full h-8 rounded-sm cursor-pointer border border-slate-200"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
