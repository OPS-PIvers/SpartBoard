import React, { useState, useMemo } from 'react';
import {
  X,
  Triangle,
  Settings2,
  Save,
  Loader2,
  Plus,
  Trash2,
} from 'lucide-react';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useBuildingSelection } from '@/hooks/useBuildingSelection';
import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';
import { BuildingSelector } from './BuildingSelector';
import {
  BloomsTaxonomyGlobalConfig,
  BloomsTaxonomyBuildingConfig,
  FeaturePermission,
} from '@/types';
import { Modal } from '@/components/common/Modal';
import {
  BLOOMS_LEVELS,
  BLOOMS_LABELS,
  BLOOMS_COLORS,
  CONTENT_CATEGORIES,
  CATEGORY_LABELS,
  type BloomsLevel,
  type ContentCategory,
} from '@/components/widgets/BloomsTaxonomy/constants';
import { DEFAULT_BLOOMS_CONTENT } from '@/components/widgets/BloomsTaxonomy/defaultContent';
import { SettingsLabel } from '@/components/common/SettingsLabel';
import { useDashboard } from '@/context/useDashboard';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { Checkbox } from '@/components/common/Checkbox';
import { SectionLabel } from '@/components/common/SectionLabel';

const normalizeConfig = (raw: unknown): BloomsTaxonomyGlobalConfig => {
  const config = raw as BloomsTaxonomyGlobalConfig | undefined;
  return { buildingDefaults: config?.buildingDefaults ?? {} };
};

interface BloomsTaxonomyConfigurationModalProps {
  isOpen: boolean;
  onClose: () => void;
  permission: FeaturePermission;
  onSave: (updates: Partial<FeaturePermission>) => void;
}

export const BloomsTaxonomyConfigurationModal: React.FC<
  BloomsTaxonomyConfigurationModalProps
> = ({ isOpen, onClose, permission, onSave }) => {
  // Relies on DashboardProvider being mounted in the tree. Today this modal is
  // always rendered under AdminSettings → DashboardView, so the provider is
  // present. If this modal is ever hosted from an admin-only route that does
  // not mount DashboardProvider, useDashboard() will throw — mount the provider
  // there or lift addToast to a provider that is always available.
  const { addToast } = useDashboard();
  const BUILDINGS = useAdminBuildings();
  const [config, setConfig] = useState<BloomsTaxonomyGlobalConfig>(() =>
    normalizeConfig(permission.config)
  );
  const [saving, setSaving] = useState(false);
  const [selectedBuildingId, setSelectedBuildingId] =
    useBuildingSelection(BUILDINGS);
  const [selectedLevel, setSelectedLevel] = useState<BloomsLevel>('remember');

  // Sync state if permission.config changes externally
  const [prevConfig, setPrevConfig] = useState(permission.config);
  if (permission.config !== prevConfig) {
    setPrevConfig(permission.config);
    setConfig(normalizeConfig(permission.config));
  }

  const handleSave = () => {
    setSaving(true);
    try {
      onSave({
        config: config as unknown as Record<string, unknown>,
      });
      addToast("Bloom's Taxonomy configuration saved!", 'success');
      onClose();
    } catch (err) {
      console.error("Failed to save Bloom's Taxonomy config:", err);
      addToast('Failed to save configuration.', 'error');
    } finally {
      setSaving(false);
    }
  };

  // useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.
  const canonicalId = canonicalBuildingId(selectedBuildingId);
  const buildingDefaults = useMemo(
    () => canonicalizeBuildingKeyedRecord(config.buildingDefaults ?? {}),
    [config.buildingDefaults]
  );

  const currentBuildingConfig = useMemo(
    () =>
      buildingDefaults[canonicalId] ?? {
        availableCategories: [...CONTENT_CATEGORIES],
        defaultEnabledCategories: [...CONTENT_CATEGORIES],
        contentOverrides: {},
      },
    [buildingDefaults, canonicalId]
  );

  const updateBuilding = (updates: Partial<BloomsTaxonomyBuildingConfig>) => {
    setConfig((prev) => ({
      ...prev,
      buildingDefaults: {
        ...canonicalizeBuildingKeyedRecord(prev.buildingDefaults ?? {}),
        [canonicalId]: {
          ...currentBuildingConfig,
          ...updates,
        },
      },
    }));
  };

  // Content editor helpers
  const getItemsForLevelCategory = (
    level: BloomsLevel,
    category: ContentCategory
  ): string[] => {
    return (
      currentBuildingConfig.contentOverrides?.[level]?.[category] ??
      DEFAULT_BLOOMS_CONTENT[level]?.[category] ??
      []
    );
  };

  const updateItems = (
    level: BloomsLevel,
    category: ContentCategory,
    items: string[]
  ) => {
    const overrides = {
      ...(currentBuildingConfig.contentOverrides ?? {}),
      [level]: {
        ...(currentBuildingConfig.contentOverrides?.[level] ?? {}),
        [category]: items,
      },
    };
    updateBuilding({ contentOverrides: overrides });
  };

  const addItem = (level: BloomsLevel, category: ContentCategory) => {
    const items = getItemsForLevelCategory(level, category);
    updateItems(level, category, [...items, '']);
  };

  const removeItem = (
    level: BloomsLevel,
    category: ContentCategory,
    index: number
  ) => {
    const items = getItemsForLevelCategory(level, category);
    updateItems(
      level,
      category,
      items.filter((_, i) => i !== index)
    );
  };

  const updateItem = (
    level: BloomsLevel,
    category: ContentCategory,
    index: number,
    value: string
  ) => {
    const items = getItemsForLevelCategory(level, category);
    const next = [...items];
    next[index] = value;
    updateItems(level, category, next);
  };

  const availableCategories = currentBuildingConfig.availableCategories ?? [
    ...CONTENT_CATEGORIES,
  ];
  const defaultEnabled = currentBuildingConfig.defaultEnabledCategories ?? [
    ...CONTENT_CATEGORIES,
  ];

  const toggleAvailable = (cat: ContentCategory) => {
    const next = availableCategories.includes(cat)
      ? availableCategories.filter((c) => c !== cat)
      : [...availableCategories, cat];
    updateBuilding({
      availableCategories: next,
      // Also remove from defaults if no longer available
      defaultEnabledCategories: defaultEnabled.filter((c) => next.includes(c)),
    });
  };

  const toggleDefaultEnabled = (cat: ContentCategory) => {
    const next = defaultEnabled.includes(cat)
      ? defaultEnabled.filter((c) => c !== cat)
      : [...defaultEnabled, cat];
    updateBuilding({ defaultEnabledCategories: next });
  };

  if (!isOpen) return null;

  const header = (
    <div className="px-6 py-3.5 flex items-center justify-between gap-3 bg-brand-blue-primary text-white rounded-t-2xl shrink-0">
      <div className="flex items-center gap-3">
        <div className="p-2 bg-white/15 rounded-xl text-white">
          <Triangle className="w-6 h-6" />
        </div>
        <div>
          <h2 className="text-lg font-black text-white tracking-tight">
            Bloom&apos;s Taxonomy Administration
          </h2>
          <p className="text-xs text-white/80 font-medium uppercase tracking-wider">
            Content & Categories
          </p>
        </div>
      </div>
      <button
        // no-tour-anchor: header X duplicates the anchored footer Close
        onClick={onClose}
        className="p-2 hover:bg-white/15 rounded-full text-white/80 transition-colors"
      >
        <X className="w-6 h-6" />
      </button>
    </div>
  );

  const footer = (
    <div className="flex items-center justify-between w-full">
      <SectionLabel as="p" tone="faint" space="none">
        Building: {BUILDINGS.find((b) => b.id === selectedBuildingId)?.name}
      </SectionLabel>
      <div className="flex gap-3">
        <button
          {...tourTypeAttr('admin.widget-config.close', 'blooms-taxonomy')}
          onClick={onClose}
          className="px-6 py-2.5 rounded-2xl text-sm font-black text-slate-500 hover:bg-white transition-all border border-transparent hover:border-slate-200"
        >
          Cancel
        </button>
        <button
          {...tourTypeAttr('admin.widget-config.save', 'blooms-taxonomy')}
          onClick={handleSave}
          disabled={saving}
          className="px-8 py-2.5 bg-indigo-600 text-white rounded-2xl text-sm font-black shadow-lg shadow-indigo-500/20 hover:bg-indigo-700 transition-all flex items-center gap-2 disabled:opacity-50"
        >
          {saving ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" /> Saving...
            </>
          ) : (
            <>
              <Save className="w-4 h-4" /> Save Configuration
            </>
          )}
        </button>
      </div>
    </div>
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="max-w-5xl"
      customHeader={header}
      footer={footer}
      className="p-0!"
      contentClassName=""
      footerClassName="px-6 py-4 flex items-center justify-between w-full"
    >
      <div className="p-6 space-y-8">
        {/* Building Selector */}
        <section className="space-y-4">
          <div>
            <SettingsLabel icon={Settings2}>
              Select Building to Configure
            </SettingsLabel>
            <BuildingSelector
              selectedId={selectedBuildingId}
              onSelect={setSelectedBuildingId}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 animate-in fade-in slide-in-from-top-2 duration-300">
            {/* Left: Category & AI settings */}
            <div className="space-y-6">
              {/* Available Categories */}
              <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 space-y-4">
                <SectionLabel
                  as="h4"
                  size="sm"
                  weight="black"
                  tone="strong"
                  block={false}
                  className="flex items-center gap-2"
                >
                  <Settings2 className="w-4 h-4 text-indigo-500" /> Available
                  Categories
                </SectionLabel>
                <div className="space-y-2">
                  {(CONTENT_CATEGORIES as readonly ContentCategory[]).map(
                    (cat) => (
                      <label
                        key={cat}
                        className="flex items-center gap-2 cursor-pointer text-sm text-slate-700"
                      >
                        <Checkbox
                          anchor={tourFieldAttr(
                            'admin.widget-config.field',
                            'blooms-taxonomy',
                            `available-${cat}`
                          )}
                          checked={availableCategories.includes(cat)}
                          onChange={() => toggleAvailable(cat)}
                        />
                        {CATEGORY_LABELS[cat]}
                      </label>
                    )
                  )}
                </div>
              </div>

              {/* Default Enabled Categories */}
              <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 space-y-4">
                <SectionLabel
                  as="h4"
                  size="sm"
                  weight="black"
                  tone="strong"
                  space="none"
                >
                  Default Enabled Categories
                </SectionLabel>
                <div className="space-y-2">
                  {availableCategories.map((cat) => (
                    <label
                      key={cat}
                      className="flex items-center gap-2 cursor-pointer text-sm text-slate-700"
                    >
                      <Checkbox
                        anchor={tourFieldAttr(
                          'admin.widget-config.field',
                          'blooms-taxonomy',
                          `defaultEnabled-${cat}`
                        )}
                        checked={defaultEnabled.includes(cat)}
                        onChange={() => toggleDefaultEnabled(cat)}
                      />
                      {CATEGORY_LABELS[cat]}
                    </label>
                  ))}
                </div>
              </div>
            </div>

            {/* Right: Content Editor */}
            <div className="space-y-4">
              <div className="bg-slate-50 p-5 rounded-2xl border border-slate-200 space-y-4">
                <SectionLabel
                  as="h4"
                  size="sm"
                  weight="black"
                  tone="strong"
                  block={false}
                  className="flex items-center gap-2"
                >
                  <Settings2 className="w-4 h-4 text-indigo-500" /> Content
                  Editor
                </SectionLabel>

                {/* Level tabs */}
                <div className="flex flex-wrap gap-1">
                  {BLOOMS_LEVELS.map((level) => (
                    <button
                      key={level}
                      {...tourFieldAttr(
                        'admin.widget-config.field',
                        'blooms-taxonomy',
                        `level-${level}`
                      )}
                      onClick={() => setSelectedLevel(level)}
                      className="px-3 py-1.5 rounded-lg text-xs font-bold transition-all"
                      style={
                        selectedLevel === level
                          ? {
                              backgroundColor: BLOOMS_COLORS[level],
                              color: 'white',
                            }
                          : {
                              backgroundColor: 'transparent',
                              color: BLOOMS_COLORS[level],
                              border: `1px solid ${BLOOMS_COLORS[level]}40`,
                            }
                      }
                    >
                      {BLOOMS_LABELS[level]}
                    </button>
                  ))}
                </div>

                {/* Category content for selected level */}
                <div className="space-y-4 max-h-[400px] overflow-y-auto pr-1">
                  {(CONTENT_CATEGORIES as readonly ContentCategory[]).map(
                    (cat) => {
                      const items = getItemsForLevelCategory(
                        selectedLevel,
                        cat
                      );
                      return (
                        <div
                          key={cat}
                          className="bg-white p-3 rounded-xl border border-slate-200 space-y-2"
                        >
                          <div className="flex items-center justify-between">
                            <SectionLabel
                              as="h5"
                              size="xs"
                              tracking="wider"
                              tone="secondary"
                              space="none"
                            >
                              {CATEGORY_LABELS[cat]}
                            </SectionLabel>
                            <button
                              {...tourFieldAttr(
                                'admin.widget-config.field',
                                'blooms-taxonomy',
                                `add-${cat}`
                              )}
                              onClick={() => addItem(selectedLevel, cat)}
                              className="p-1 text-indigo-500 hover:bg-indigo-50 rounded-sm transition-colors"
                              title="Add item"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          {items.map((item, idx) => (
                            <div key={idx} className="flex items-center gap-1">
                              <input
                                type="text"
                                {...tourFieldAttr(
                                  'admin.widget-config.field',
                                  'blooms-taxonomy',
                                  `item-${cat}-${idx}`
                                )}
                                value={item}
                                onChange={(e) =>
                                  updateItem(
                                    selectedLevel,
                                    cat,
                                    idx,
                                    e.target.value
                                  )
                                }
                                className="flex-1 text-xs border border-slate-200 rounded-sm px-2 py-1 text-slate-700 focus:border-indigo-400 focus:ring-1 focus:ring-indigo-400 outline-hidden"
                              />
                              <button
                                {...tourFieldAttr(
                                  'admin.widget-config.field',
                                  'blooms-taxonomy',
                                  `remove-${cat}-${idx}`
                                )}
                                onClick={() =>
                                  removeItem(selectedLevel, cat, idx)
                                }
                                className="p-1 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-sm transition-colors"
                                title="Remove item"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                          {items.length === 0 && (
                            <p className="text-xs text-slate-400 italic">
                              No items. Click + to add.
                            </p>
                          )}
                        </div>
                      );
                    }
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </Modal>
  );
};
