import { DraftNumberField } from './DraftNumberField';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { SoundboardConfigurationPanel } from './SoundboardConfigurationPanel';
import { WeatherDetailsBuildings } from './WeatherDetailsBuildings';
import React, { useState } from 'react';
import { useAuth } from '@/context/useAuth';
import { ImagePicker } from '@/components/common/imagePicker/ImagePicker';
import {
  FeaturePermission,
  WidgetType,
  InternalToolType,
  WeatherGlobalConfig,
  WeatherTemperatureRange,
  ExpectationsGlobalConfig,
  TalkingToolGlobalConfig,
  ToolMetadata,
} from '@/types';
import {
  Plus,
  Trash2,
  Image as ImageIcon,
  X,
  Loader2,
  Upload,
  AppWindow,
} from 'lucide-react';
import { ExpectationsConfigurationPanel } from './ExpectationsConfigurationPanel';
import { ScheduleConfigurationPanel } from './ScheduleConfigurationPanel';
import { ClockConfigurationPanel } from './ClockConfigurationPanel';
import { TimeToolConfigurationPanel } from './TimeToolConfigurationPanel';
import { ChecklistConfigurationPanel } from './ChecklistConfigurationPanel';
import { ArtsLettersAgendaConfigurationPanel } from './ArtsLettersAgendaConfigurationPanel';
import { AiResponsibleUseConfigurationPanel } from './AiResponsibleUseConfigurationPanel';
import { SoundConfigurationPanel } from './SoundConfigurationPanel';
import { NoteConfigurationPanel } from './NoteConfigurationPanel';
import { TrafficLightConfigurationPanel } from './TrafficLightConfigurationPanel';
import { RandomConfigurationPanel } from './RandomConfigurationPanel';
import { DiceConfigurationPanel } from './DiceConfigurationPanel';
import { ScoreboardConfigurationPanel } from './ScoreboardConfigurationPanel';
import { DrawingConfigurationPanel } from './DrawingConfigurationPanel';
import { TalkingToolConfigurationPanel } from './TalkingToolConfigurationPanel';
import { GuidedLearningConfigurationPanel } from '@/components/admin/GuidedLearningConfigurationPanel';
import { MaterialsConfigurationPanel } from './MaterialsConfigurationPanel';
import { MathToolsConfigurationPanel } from './MathToolsConfigurationPanel';
import { NextUpConfigurationPanel } from './NextUpConfigurationPanel';
import { CarRiderConfigurationPanel } from './CarRiderConfigurationPanel';
import { BlendingBoardConfigurationPanel } from './BlendingBoardConfigurationPanel';
import { PollConfigurationPanel } from './PollConfigurationPanel';
import { ActivityWallConfigurationPanel } from './ActivityWallConfigurationPanel';
import { QRConfigurationPanel } from './QRConfigurationPanel';
import { EmbedConfigurationPanel } from './EmbedConfigurationPanel';
import { BreathingConfigurationPanel } from './BreathingConfigurationPanel';
import { NumberLineConfigurationPanel } from './NumberLineConfigurationPanel';
import { ClassesConfigurationPanel } from './ClassesConfigurationPanel';
import { HotspotImageConfigurationPanel } from './HotspotImageConfigurationPanel';
import { ConceptWebConfigurationPanel } from './ConceptWebConfigurationPanel';
import { SyntaxFramerConfigurationPanel } from './SyntaxFramerConfigurationPanel';
import { SeatingChartConfigurationPanel } from './SeatingChartConfigurationPanel';
import { RevealGridConfigurationPanel } from './RevealGridConfigurationPanel';
import { RecessGearConfigurationPanel } from './RecessGearConfigurationPanel';
import { SmartNotebookConfigurationPanel } from './SmartNotebookConfigurationPanel';
import { UrlConfigurationPanel } from './UrlConfigurationPanel';
import { CountdownConfigurationPanel } from './CountdownConfigurationPanel';
import { First5ConfigurationPanel } from './First5ConfigurationPanel';
import { DockDefaultsPanel } from './DockDefaultsPanel';
import { LunchCountConfigurationPanel } from './LunchCountConfigurationPanel';
import { NeedDoPutThenConfigurationPanel } from './NeedDoPutThenConfigurationPanel';
import { StationsConfigurationPanel } from './StationsConfigurationPanel';
import { FlashcardsConfigurationPanel } from './FlashcardsConfigurationPanel';
import { RoutineGuideConfigurationPanel } from './RoutineGuideConfigurationPanel';
import { Toggle } from '@/components/common/Toggle';

// Shared prop shape for all "building-defaults" config panels
type BuildingConfigPanel = React.ComponentType<{
  uploadWeatherImage?: (rangeId: string, file: File) => Promise<string>;
  showMessage?: (type: 'success' | 'error', text: string) => void;
  config: Record<string, unknown>;
  onChange: (newConfig: Record<string, unknown>) => void;
}>;

// Map from widget/tool type to its building-defaults configuration panel.
// Catalyst is excluded here because it requires additional props.

const LunchCountBuildingConfigPanel: BuildingConfigPanel = ({
  config,
  onChange,
}) => {
  const { buildingDefaults: _buildingDefaults, ...sanitizedConfig } = config;
  return (
    <LunchCountConfigurationPanel
      config={sanitizedConfig}
      onChange={(newConfig) => {
        const { buildingDefaults: _ignoredBuildingDefaults, ...nextConfig } =
          newConfig;
        onChange(nextConfig);
      }}
    />
  );
};

const BUILDING_CONFIG_PANELS: Partial<Record<string, BuildingConfigPanel>> = {
  routineGuide:
    RoutineGuideConfigurationPanel as unknown as BuildingConfigPanel,
  lunchCount: LunchCountBuildingConfigPanel,
  url: UrlConfigurationPanel,
  soundboard: SoundboardConfigurationPanel as unknown as BuildingConfigPanel,
  schedule: ScheduleConfigurationPanel as unknown as BuildingConfigPanel,
  clock: ClockConfigurationPanel as unknown as BuildingConfigPanel,
  'time-tool': TimeToolConfigurationPanel as unknown as BuildingConfigPanel,
  checklist: ChecklistConfigurationPanel as unknown as BuildingConfigPanel,
  'arts-letters-agenda':
    ArtsLettersAgendaConfigurationPanel as unknown as BuildingConfigPanel,
  'ai-responsible-use':
    AiResponsibleUseConfigurationPanel as unknown as BuildingConfigPanel,
  sound: SoundConfigurationPanel as unknown as BuildingConfigPanel,
  text: NoteConfigurationPanel as unknown as BuildingConfigPanel,
  traffic: TrafficLightConfigurationPanel as unknown as BuildingConfigPanel,
  random: RandomConfigurationPanel as unknown as BuildingConfigPanel,
  dice: DiceConfigurationPanel as unknown as BuildingConfigPanel,
  scoreboard: ScoreboardConfigurationPanel as unknown as BuildingConfigPanel,
  drawing: DrawingConfigurationPanel as unknown as BuildingConfigPanel,
  materials: MaterialsConfigurationPanel as unknown as BuildingConfigPanel,
  mathTools: MathToolsConfigurationPanel,
  nextUp: NextUpConfigurationPanel as unknown as BuildingConfigPanel,
  'car-rider-pro': CarRiderConfigurationPanel as unknown as BuildingConfigPanel,
  'blending-board':
    BlendingBoardConfigurationPanel as unknown as BuildingConfigPanel,
  poll: PollConfigurationPanel as unknown as BuildingConfigPanel,
  'activity-wall': ActivityWallConfigurationPanel,
  qr: QRConfigurationPanel as unknown as BuildingConfigPanel,
  embed: EmbedConfigurationPanel as unknown as BuildingConfigPanel,
  breathing: BreathingConfigurationPanel as unknown as BuildingConfigPanel,
  numberLine: NumberLineConfigurationPanel as unknown as BuildingConfigPanel,
  'hotspot-image':
    HotspotImageConfigurationPanel as unknown as BuildingConfigPanel,
  'concept-web': ConceptWebConfigurationPanel,
  'syntax-framer':
    SyntaxFramerConfigurationPanel as unknown as BuildingConfigPanel,
  'seating-chart': SeatingChartConfigurationPanel,
  'reveal-grid': RevealGridConfigurationPanel,
  recessGear: RecessGearConfigurationPanel,
  classes: ClassesConfigurationPanel as unknown as BuildingConfigPanel,
  smartNotebook:
    SmartNotebookConfigurationPanel as unknown as BuildingConfigPanel,
  'guided-learning': GuidedLearningConfigurationPanel,
  countdown: CountdownConfigurationPanel as unknown as BuildingConfigPanel,
  'first-5': First5ConfigurationPanel as unknown as BuildingConfigPanel,
  'need-do-put-then':
    NeedDoPutThenConfigurationPanel as unknown as BuildingConfigPanel,
  stations: StationsConfigurationPanel as unknown as BuildingConfigPanel,
  flashcards: FlashcardsConfigurationPanel,
};

interface FeatureConfigurationPanelProps {
  tool: ToolMetadata;
  permission: FeaturePermission;
  updatePermission: (
    widgetType: WidgetType | InternalToolType,
    updates: Partial<FeaturePermission>
  ) => void;
  showMessage: (type: 'success' | 'error', text: string) => void;
  uploadWeatherImage: (rangeId: string, file: File) => Promise<string>;
}

export const FeatureConfigurationPanel: React.FC<
  FeatureConfigurationPanelProps
> = ({
  tool,
  permission,
  updatePermission,
  showMessage,
  uploadWeatherImage,
}) => {
  const [uploadingRangeId, setUploadingRangeId] = useState<string | null>(null);
  const { canAccessFeature } = useAuth();
  const unifiedPicker = canAccessFeature('unified-image-picker');

  const addWeatherRange = (widgetType: WidgetType | InternalToolType) => {
    const config = (permission.config ?? {
      fetchingStrategy: 'client',
      updateFrequencyMinutes: 15,
      temperatureRanges: [],
    }) as unknown as WeatherGlobalConfig;

    const newRange: WeatherTemperatureRange = {
      id: crypto.randomUUID(),
      min: 0,
      max: 100,
      message: 'New Range',
    };

    updatePermission(widgetType, {
      config: {
        ...config,
        temperatureRanges: [...(config.temperatureRanges ?? []), newRange],
      },
    });
  };

  const updateWeatherRange = (
    widgetType: WidgetType | InternalToolType,
    rangeId: string,
    updates: Partial<WeatherTemperatureRange>
  ) => {
    const config = (permission.config ?? {}) as unknown as WeatherGlobalConfig;
    const ranges = config.temperatureRanges ?? [];

    const newRanges = ranges.map((r) =>
      r.id === rangeId ? { ...r, ...updates } : r
    );

    updatePermission(widgetType, {
      config: { ...config, temperatureRanges: newRanges },
    });
  };

  const removeWeatherRange = (
    widgetType: WidgetType | InternalToolType,
    rangeId: string
  ) => {
    const config = (permission.config ?? {}) as unknown as WeatherGlobalConfig;
    const ranges = config.temperatureRanges ?? [];

    updatePermission(widgetType, {
      config: {
        ...config,
        temperatureRanges: ranges.filter((r) => r.id !== rangeId),
      },
    });
  };

  const handleWeatherImageUpload = async (
    widgetType: WidgetType | InternalToolType,
    rangeId: string,
    file: File
  ) => {
    if (!file) return;
    setUploadingRangeId(rangeId);
    try {
      const url = await uploadWeatherImage(rangeId, file);
      updateWeatherRange(widgetType, rangeId, { imageUrl: url });
      showMessage('success', 'Image uploaded');
    } catch (e) {
      console.error(e);
      showMessage('error', 'Upload failed');
    } finally {
      setUploadingRangeId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Dock Defaults (Global) */}
      <DockDefaultsPanel
        config={{
          dockDefaults:
            (permission.config?.dockDefaults as Record<string, boolean>) ?? {},
        }}
        onChange={(dockDefaults) =>
          updatePermission(tool.type, {
            config: { ...(permission.config ?? {}), dockDefaults },
          })
        }
      />

      {tool.type === 'weather' && (
        <div className="space-y-4">
          {(() => {
            const config = (permission.config ?? {
              fetchingStrategy: 'client',
              updateFrequencyMinutes: 15,
              temperatureRanges: [],
            }) as unknown as WeatherGlobalConfig;

            return (
              <>
                <div>
                  <label className="text-xxs font-bold text-slate-500 uppercase mb-1 block">
                    Fetching Strategy
                  </label>
                  <div className="flex bg-white rounded-lg border border-slate-200 p-1">
                    <button
                      onClick={() =>
                        updatePermission(tool.type, {
                          config: {
                            ...config,
                            fetchingStrategy: 'client',
                          },
                        })
                      }
                      title="Each teacher fetches weather directly. Uses more API calls."
                      {...tourFieldAttr(
                        'admin.widget-config.field',
                        'weather',
                        'fetchingStrategy-client'
                      )}
                      className={`flex-1 py-1.5 text-xxs font-bold rounded transition-colors ${
                        config.fetchingStrategy === 'client' ||
                        !config.fetchingStrategy
                          ? 'bg-brand-blue-primary text-white shadow-xs'
                          : 'text-slate-500 hover:bg-slate-50'
                      }`}
                    >
                      Client (Direct)
                    </button>
                    <button
                      onClick={() =>
                        updatePermission(tool.type, {
                          config: {
                            ...config,
                            fetchingStrategy: 'admin_proxy',
                          },
                        })
                      }
                      title="Fetched once for all teachers. Saves API calls."
                      {...tourFieldAttr(
                        'admin.widget-config.field',
                        'weather',
                        'fetchingStrategy-admin_proxy'
                      )}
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
                      <label className="text-xxs font-bold text-slate-500 uppercase mb-1 block">
                        Data Source
                      </label>
                      <div className="flex bg-white rounded-lg border border-slate-200 p-1">
                        <button
                          onClick={() =>
                            updatePermission(tool.type, {
                              config: {
                                ...config,
                                source: 'openweather',
                              },
                            })
                          }
                          {...tourFieldAttr(
                            'admin.widget-config.field',
                            'weather',
                            'source-openweather'
                          )}
                          className={`flex-1 py-1.5 text-xxs font-bold rounded transition-colors ${
                            config.source === 'openweather' || !config.source
                              ? 'bg-brand-blue-primary text-white shadow-xs'
                              : 'text-slate-500 hover:bg-slate-50'
                          }`}
                        >
                          OpenWeather
                        </button>
                        <button
                          onClick={() =>
                            updatePermission(tool.type, {
                              config: {
                                ...config,
                                source: 'earth_networks',
                              },
                            })
                          }
                          {...tourFieldAttr(
                            'admin.widget-config.field',
                            'weather',
                            'source-earth_networks'
                          )}
                          className={`flex-1 py-1.5 text-xxs font-bold rounded transition-colors ${
                            config.source === 'earth_networks'
                              ? 'bg-brand-blue-primary text-white shadow-xs'
                              : 'text-slate-500 hover:bg-slate-50'
                          }`}
                        >
                          Earth Networks
                        </button>
                      </div>
                    </div>

                    {(config.source === 'openweather' || !config.source) && (
                      <div>
                        <label className="text-xxs font-bold text-slate-500 uppercase mb-1 block">
                          City (Optional)
                        </label>
                        <input
                          type="text"
                          placeholder="Default: Local Station"
                          {...tourFieldAttr(
                            'admin.widget-config.field',
                            'weather',
                            'city'
                          )}
                          value={config.city ?? ''}
                          onChange={(e) =>
                            updatePermission(tool.type, {
                              config: {
                                ...config,
                                city: e.target.value,
                              },
                            })
                          }
                          className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-sm focus:ring-1 focus:ring-brand-blue-primary outline-hidden"
                        />
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label className="text-xxs font-bold text-slate-500 uppercase mb-1 block">
                    Update Frequency (Minutes)
                  </label>
                  <DraftNumberField
                    min="5"
                    max="1440"
                    {...tourFieldAttr(
                      'admin.widget-config.field',
                      'weather',
                      'updateFrequencyMinutes'
                    )}
                    value={config.updateFrequencyMinutes ?? 15}
                    onCommit={(val) =>
                      updatePermission(tool.type, {
                        config: { ...config, updateFrequencyMinutes: val },
                      })
                    }
                    className="w-full px-2 py-1.5 text-xs border border-slate-300 rounded-sm focus:ring-1 focus:ring-brand-blue-primary outline-hidden"
                  />
                </div>

                <div className="flex items-center justify-between p-2 bg-white rounded-lg border border-slate-200">
                  <span className="text-xxs font-bold text-slate-500 uppercase">
                    Show &quot;Feels Like&quot; Temperature
                  </span>
                  <Toggle
                    label="Show Feels Like Temperature"
                    checked={config.showFeelsLike ?? false}
                    onChange={(checked) =>
                      updatePermission(tool.type, {
                        config: {
                          ...config,
                          showFeelsLike: checked,
                        },
                      })
                    }
                    size="xs"
                    showLabels={false}
                    anchor={tourFieldAttr(
                      'admin.widget-config.field',
                      'weather',
                      'showFeelsLike'
                    )}
                  />
                </div>

                <WeatherDetailsBuildings
                  config={config}
                  onChange={(next) =>
                    updatePermission(tool.type, {
                      config: next as unknown as Record<string, unknown>,
                    })
                  }
                />

                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-xxs font-bold text-slate-500 uppercase block">
                      Temperature Ranges
                    </label>
                    <button
                      onClick={() => addWeatherRange(tool.type)}
                      {...tourTypeAttr('admin.widget-config.add', 'weather')}
                      className="text-xxs font-bold text-brand-blue-primary hover:text-brand-blue-dark flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" /> Add Range
                    </button>
                  </div>

                  <div className="space-y-2">
                    {(config.temperatureRanges || []).map((range) => (
                      <div
                        key={range.id}
                        className="bg-white border border-slate-200 rounded-lg p-2 space-y-2"
                      >
                        <div className="flex items-center gap-2">
                          <select
                            value={range.type ?? 'range'}
                            {...tourFieldAttr(
                              'admin.widget-config.field',
                              'weather',
                              `rangeType-${range.id}`
                            )}
                            onChange={(e) =>
                              updateWeatherRange(tool.type, range.id, {
                                type: e.target
                                  .value as WeatherTemperatureRange['type'],
                              })
                            }
                            className="text-xxs font-bold border border-slate-200 rounded-sm px-1 py-1"
                          >
                            <option value="range">Range</option>
                            <option value="above">Above</option>
                            <option value="below">Below</option>
                          </select>

                          {(range.type === 'range' || !range.type) && (
                            <>
                              <DraftNumberField
                                placeholder="Min"
                                value={range.min}
                                onCommit={(val) =>
                                  updateWeatherRange(tool.type, range.id, {
                                    min: val,
                                  })
                                }
                                className="w-14 px-1.5 py-1 text-xs border border-slate-200 rounded-sm text-center"
                                title="Min Temp"
                                {...tourFieldAttr(
                                  'admin.widget-config.field',
                                  'weather',
                                  `rangeMin-${range.id}`
                                )}
                              />
                              <span className="text-slate-400 text-xs">-</span>
                              <DraftNumberField
                                placeholder="Max"
                                value={range.max}
                                onCommit={(val) =>
                                  updateWeatherRange(tool.type, range.id, {
                                    max: val,
                                  })
                                }
                                className="w-14 px-1.5 py-1 text-xs border border-slate-200 rounded-sm text-center"
                                title="Max Temp"
                                {...tourFieldAttr(
                                  'admin.widget-config.field',
                                  'weather',
                                  `rangeMax-${range.id}`
                                )}
                              />
                            </>
                          )}

                          {range.type === 'above' && (
                            <div className="flex items-center gap-2 flex-1">
                              <span className="text-xxs font-bold text-slate-400 uppercase">
                                Above
                              </span>
                              <DraftNumberField
                                placeholder="Temp"
                                value={range.min}
                                {...tourFieldAttr(
                                  'admin.widget-config.field',
                                  'weather',
                                  `rangeAbove-${range.id}`
                                )}
                                onCommit={(val) =>
                                  updateWeatherRange(tool.type, range.id, {
                                    min: val,
                                  })
                                }
                                className="w-14 px-1.5 py-1 text-xs border border-slate-200 rounded-sm text-center"
                              />
                            </div>
                          )}

                          {range.type === 'below' && (
                            <div className="flex items-center gap-2 flex-1">
                              <span className="text-xxs font-bold text-slate-400 uppercase">
                                Below
                              </span>
                              <DraftNumberField
                                placeholder="Temp"
                                value={range.max}
                                {...tourFieldAttr(
                                  'admin.widget-config.field',
                                  'weather',
                                  `rangeBelow-${range.id}`
                                )}
                                onCommit={(val) =>
                                  updateWeatherRange(tool.type, range.id, {
                                    max: val,
                                  })
                                }
                                className="w-14 px-1.5 py-1 text-xs border border-slate-200 rounded-sm text-center"
                              />
                            </div>
                          )}

                          <div className="flex-1" />
                          <button
                            onClick={() =>
                              removeWeatherRange(tool.type, range.id)
                            }
                            {...tourTypeAttr(
                              'admin.widget-config.remove',
                              'weather'
                            )}
                            className="text-red-500 hover:text-red-700 p-1"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <input
                          type="text"
                          placeholder="Display Message..."
                          {...tourFieldAttr(
                            'admin.widget-config.field',
                            'weather',
                            `rangeMessage-${range.id}`
                          )}
                          value={range.message}
                          onChange={(e) =>
                            updateWeatherRange(tool.type, range.id, {
                              message: e.target.value,
                            })
                          }
                          className="w-full px-2 py-1.5 text-xs border border-slate-200 rounded-sm focus:border-brand-blue-primary outline-hidden"
                        />

                        {unifiedPicker ? (
                          <ImagePicker
                            value={range.imageUrl}
                            pasteScope="element"
                            tourScope={{
                              type: 'weather',
                              field: `rangeImage-${range.id}`,
                            }}
                            tourOverrides={{
                              remove: tourFieldAttr(
                                'admin.widget-config.field',
                                'weather',
                                `rangeImageClear-${range.id}`
                              ),
                            }}
                            upload={(file) =>
                              uploadWeatherImage(range.id, file)
                            }
                            onChange={(url) =>
                              updateWeatherRange(tool.type, range.id, {
                                imageUrl: url,
                              })
                            }
                            onRemove={() =>
                              updateWeatherRange(tool.type, range.id, {
                                imageUrl: undefined,
                              })
                            }
                          />
                        ) : (
                          <div className="flex items-center gap-2">
                            {range.imageUrl ? (
                              <div className="relative w-10 h-10 rounded-sm bg-slate-100 overflow-hidden shrink-0 group">
                                <img
                                  src={range.imageUrl}
                                  alt="Range"
                                  className="w-full h-full object-cover"
                                />
                                <button
                                  onClick={() =>
                                    updateWeatherRange(tool.type, range.id, {
                                      imageUrl: undefined,
                                    })
                                  }
                                  {...tourFieldAttr(
                                    'admin.widget-config.field',
                                    'weather',
                                    `rangeImageClear-${range.id}`
                                  )}
                                  className="absolute inset-0 bg-black/50 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity text-white"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              </div>
                            ) : (
                              <div className="w-10 h-10 rounded-sm bg-slate-50 border border-dashed border-slate-300 flex items-center justify-center shrink-0">
                                <ImageIcon className="w-4 h-4 text-slate-300" />
                              </div>
                            )}

                            <div className="flex-1">
                              <label className="flex items-center gap-2 cursor-pointer bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-sm px-3 py-1.5 transition-colors w-max">
                                {uploadingRangeId === range.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-blue-primary" />
                                ) : (
                                  <Upload className="w-3.5 h-3.5 text-slate-500" />
                                )}
                                <span className="text-xxs font-bold text-slate-600 uppercase">
                                  {range.imageUrl
                                    ? 'Change Image'
                                    : 'Upload Image'}
                                </span>
                                <input
                                  // no-tour-anchor: hidden file input opened by its upload button
                                  type="file"
                                  className="hidden"
                                  accept="image/*"
                                  onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (file) {
                                      void handleWeatherImageUpload(
                                        tool.type,
                                        range.id,
                                        file
                                      );
                                    }
                                  }}
                                  disabled={!!uploadingRangeId}
                                />
                              </label>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </>
            );
          })()}
        </div>
      )}

      {tool.type === 'talking-tool' && (
        <div className="space-y-4">
          <TalkingToolConfigurationPanel
            config={
              (permission.config as TalkingToolGlobalConfig | undefined) ?? {
                categories: [],
              }
            }
            onChange={(newConfig) =>
              updatePermission(tool.type, {
                config: newConfig as unknown as Record<string, unknown>,
              })
            }
          />
        </div>
      )}

      {tool.type === 'miniApp' && (
        <div className="text-center py-8 bg-slate-50 rounded-2xl border border-slate-200">
          <AppWindow className="w-10 h-10 text-violet-400 mx-auto mb-3 opacity-50" />
          <p className="text-sm font-bold text-slate-600 mb-1">
            Global Mini App Library
          </p>
          <p className="text-xxs text-slate-400 max-w-[200px] mx-auto">
            Managed in the Library.
          </p>
        </div>
      )}

      {tool.type === 'expectations' && (
        <div className="space-y-4">
          <ExpectationsConfigurationPanel
            config={
              (permission.config ?? {
                buildings: {},
              }) as unknown as ExpectationsGlobalConfig
            }
            onChange={(newConfig) =>
              updatePermission(tool.type, {
                config: newConfig as unknown as Record<string, unknown>,
              })
            }
          />
        </div>
      )}

      {(() => {
        const BuildingPanel = BUILDING_CONFIG_PANELS[tool.type];
        if (!BuildingPanel) return null;
        return (
          <div className="space-y-4">
            <BuildingPanel
              uploadWeatherImage={uploadWeatherImage}
              showMessage={showMessage}
              config={
                permission.config ?? {
                  buildingDefaults: {},
                }
              }
              onChange={(newConfig) =>
                updatePermission(tool.type, { config: newConfig })
              }
            />
          </div>
        );
      })()}

      {![
        'calendar',
        'expectations',
        'guided-learning',
        'instructionalRoutines',
        'miniApp',
        'quiz',
        'stickers',
        'talking-tool',
        'weather',
        'webcam',
        ...Object.keys(BUILDING_CONFIG_PANELS),
      ].includes(tool.type) && (
        <div className="text-center py-12 border-2 border-dashed border-slate-200 rounded-3xl bg-white">
          <p className="text-sm font-bold text-slate-500">No admin settings.</p>
        </div>
      )}
    </div>
  );
};
