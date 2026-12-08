import React from 'react';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useBuildingSelection } from '@/hooks/useBuildingSelection';
import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';
import { BuildingSelector } from './BuildingSelector';
import {
  ScoreboardGlobalConfig,
  BuildingScoreboardDefaults,
  ScoreboardDefaultTeam,
} from '@/types';
import { Plus, Trash2, GripVertical } from 'lucide-react';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';

interface ScoreboardConfigurationPanelProps {
  config: ScoreboardGlobalConfig;
  onChange: (newConfig: ScoreboardGlobalConfig) => void;
}

// Must match TEAM_COLORS in ScoreboardItem.tsx — these are the only valid
// color classes the scoreboard widget knows how to render.
import { SCOREBOARD_COLORS as AVAILABLE_COLORS } from '@/config/scoreboard';
import { Card } from '@/components/common/Card';

import { TextLinkButton } from '@/components/common/TextLinkButton';
const DEFAULT_TEAMS: ScoreboardDefaultTeam[] = [
  { id: crypto.randomUUID(), name: 'Team 1', color: 'bg-blue-500' },
  { id: crypto.randomUUID(), name: 'Team 2', color: 'bg-red-500' },
];

export const ScoreboardConfigurationPanel: React.FC<
  ScoreboardConfigurationPanelProps
> = ({ config, onChange }) => {
  const BUILDINGS = useAdminBuildings();
  const [selectedBuildingId, setSelectedBuildingId] =
    useBuildingSelection(BUILDINGS);
  // useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.
  const canonicalId = canonicalBuildingId(selectedBuildingId);

  const buildingDefaults = canonicalizeBuildingKeyedRecord(
    config.buildingDefaults ?? {}
  );
  const currentBuildingConfig: BuildingScoreboardDefaults = buildingDefaults[
    canonicalId
  ] ?? {
    buildingId: canonicalId,
    teams: DEFAULT_TEAMS,
  };

  const teams: ScoreboardDefaultTeam[] =
    currentBuildingConfig.teams ?? DEFAULT_TEAMS;

  const handleUpdateBuilding = (
    updates: Partial<BuildingScoreboardDefaults>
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

  const handleAddTeam = () => {
    const nextColor = AVAILABLE_COLORS[teams.length % AVAILABLE_COLORS.length];
    handleUpdateBuilding({
      teams: [
        ...teams,
        {
          id: crypto.randomUUID(),
          name: `Team ${teams.length + 1}`,
          color: nextColor,
        },
      ],
    });
  };

  const handleUpdateTeam = (
    id: string,
    updates: Partial<ScoreboardDefaultTeam>
  ) => {
    const next = teams.map((t) => (t.id === id ? { ...t, ...updates } : t));
    handleUpdateBuilding({ teams: next });
  };

  const handleRemoveTeam = (id: string) => {
    handleUpdateBuilding({ teams: teams.filter((t) => t.id !== id) });
  };

  const handleResetToDefault = () => {
    handleUpdateBuilding({ teams: DEFAULT_TEAMS });
  };

  return (
    <div className="space-y-6">
      {/* Building Selector */}
      <div>
        <label className="text-xxs font-bold text-slate-500 uppercase mb-2 block">
          Configure Building Scoreboard Defaults
        </label>
        <BuildingSelector
          selectedId={selectedBuildingId}
          onSelect={setSelectedBuildingId}
        />
      </div>

      <Card rounded="xl" shadow="none" className="bg-slate-50 space-y-4">
        {/* Team List */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xxs font-bold text-slate-500 uppercase block">
              Default Teams ({teams.length})
            </label>
            <TextLinkButton
              onClick={handleResetToDefault}
              anchor={tourTypeAttr('admin.widget-config.remove', 'scoreboard')}
              tone="muted"
              size="xxs"
            >
              Reset to defaults
            </TextLinkButton>
          </div>

          <div className="space-y-1.5 mb-3">
            {teams.map((team) => (
              <div key={team.id} className="space-y-1.5">
                <div className="bg-white border border-slate-200 rounded-lg px-2 py-1.5 flex items-center gap-2 shadow-xs">
                  <GripVertical className="w-3.5 h-3.5 text-slate-300 shrink-0" />

                  {/* Color swatch showing current color */}
                  <div
                    className={`w-4 h-4 rounded-full shrink-0 ${team.color ?? 'bg-blue-500'}`}
                  />

                  <input
                    {...tourFieldAttr(
                      'admin.widget-config.field',
                      'scoreboard',
                      `teamName-${team.id}`
                    )}
                    type="text"
                    value={team.name}
                    onChange={(e) =>
                      handleUpdateTeam(team.id, { name: e.target.value })
                    }
                    className="flex-1 text-xs border-none outline-hidden bg-transparent font-medium"
                    placeholder="Team name..."
                  />

                  <button
                    {...tourFieldAttr(
                      'admin.widget-config.field',
                      'scoreboard',
                      `remove-${team.id}`
                    )}
                    onClick={() => handleRemoveTeam(team.id)}
                    disabled={teams.length <= 2}
                    className="text-red-400 hover:text-red-600 p-0.5 shrink-0 disabled:opacity-30 disabled:cursor-not-allowed"
                    title={
                      teams.length <= 2
                        ? 'Minimum 2 teams required'
                        : 'Remove team'
                    }
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Color palette row */}
                <div className="flex gap-1 pl-6">
                  {AVAILABLE_COLORS.map((colorClass) => (
                    <button
                      key={colorClass}
                      {...tourFieldAttr(
                        'admin.widget-config.field',
                        'scoreboard',
                        `teamColor-${team.id}-${colorClass}`
                      )}
                      onClick={() =>
                        handleUpdateTeam(team.id, { color: colorClass })
                      }
                      className={`w-4 h-4 rounded-full ${colorClass} transition-transform hover:scale-125 ${
                        team.color === colorClass
                          ? 'ring-2 ring-offset-1 ring-slate-400'
                          : ''
                      }`}
                      title={colorClass}
                    />
                  ))}
                </div>
              </div>
            ))}

            {teams.length === 0 && (
              <div className="text-center py-4 border-2 border-dashed border-slate-200 rounded-xl text-slate-400 text-xxs italic">
                No default teams configured.
              </div>
            )}
          </div>

          {/* Add team button */}
          <button
            {...tourTypeAttr('admin.widget-config.add', 'scoreboard')}
            onClick={handleAddTeam}
            disabled={teams.length >= 8}
            className="flex items-center gap-1 px-3 py-1.5 text-xxs font-bold bg-brand-blue-primary text-white rounded-sm hover:bg-brand-blue-dark disabled:opacity-40 disabled:cursor-not-allowed transition-colors w-full justify-center"
          >
            <Plus className="w-3 h-3" /> Add Team
          </button>
          {teams.length >= 8 && (
            <p className="text-xxs text-slate-400 text-center mt-1">
              Maximum 8 teams
            </p>
          )}
        </div>
      </Card>
    </div>
  );
};
