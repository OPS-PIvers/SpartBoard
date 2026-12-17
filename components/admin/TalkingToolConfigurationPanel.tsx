import { Button } from '@/components/common/Button';
import { TextField } from '@/components/common/TextField';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import React, { useLayoutEffect, useRef } from 'react';
import { Plus, Trash2, MessageSquare } from 'lucide-react';
import {
  BuildingTalkingToolContent,
  TalkingToolGlobalConfig,
  TalkingToolCategory,
} from '@/types';
import { TalkingToolDiscourseEditor } from './TalkingToolDiscourseEditor';
import { TalkingToolStemPicture } from './TalkingToolStemPicture';
import { DEFAULT_TALKING_TOOL_CATEGORIES } from '@/config/talkingToolData';
import { IconPicker } from '@/components/widgets/InstructionalRoutines/IconPicker';
import { SettingsLabel } from '@/components/common/SettingsLabel';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useBuildingSelection } from '@/hooks/useBuildingSelection';
import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';
import { BuildingSelector } from './BuildingSelector';
import { HexColorField } from './HexColorField';
import { SectionLabel } from '@/components/common/SectionLabel';

interface TalkingToolConfigurationPanelProps {
  config: Partial<TalkingToolGlobalConfig>;
  onChange: (newConfig: TalkingToolGlobalConfig) => void;
}

export const TalkingToolConfigurationPanel: React.FC<
  TalkingToolConfigurationPanelProps
> = ({ config, onChange: emitChange }) => {
  // Every edit below rebuilds the config, so carry the building sets through.
  const onChange = (next: TalkingToolGlobalConfig) =>
    emitChange({
      ...(config.buildingContent !== undefined
        ? { buildingContent: config.buildingContent }
        : {}),
      ...next,
    });
  const categories = config.categories ?? DEFAULT_TALKING_TOOL_CATEGORIES;
  const BUILDINGS = useAdminBuildings();
  const [selectedBuildingId, setSelectedBuildingId] =
    useBuildingSelection(BUILDINGS);
  // useAdminBuildings() can hand back a legacy long-form id (e.g.
  // `schumann-elementary`) when an org's building doc predates the short-id
  // migration, so buildingDefaults reads/writes must key off the canonical id.
  const canonicalId = canonicalBuildingId(selectedBuildingId);
  const buildingDefaults = canonicalizeBuildingKeyedRecord(
    config.buildingDefaults ?? {}
  );
  const currentBuildingConfig = buildingDefaults[canonicalId] ?? {
    buildingId: canonicalId,
  };

  const buildingContent = canonicalizeBuildingKeyedRecord(
    config.buildingContent ?? {}
  );
  const updateBuildingContent = (
    next: BuildingTalkingToolContent | undefined
  ) => {
    if (!canonicalId) return;
    const { [canonicalId]: _removed, ...rest } = buildingContent;
    void _removed;
    emitChange({
      ...(config.categories !== undefined
        ? { categories: config.categories }
        : {}),
      ...(config.buildingDefaults !== undefined
        ? { buildingDefaults: config.buildingDefaults }
        : {}),
      buildingContent: next ? { ...rest, [canonicalId]: next } : rest,
    });
  };

  const updateBuildingDefaults = (
    updates: Partial<typeof currentBuildingConfig>
  ) => {
    if (!canonicalId) return;
    onChange({
      // Pass through only what was already persisted — never force the
      // DEFAULT_TALKING_TOOL_CATEGORIES fallback into storage just because
      // an admin touched the (unrelated) appearance section.
      ...(config.categories !== undefined
        ? { categories: config.categories }
        : {}),
      buildingDefaults: {
        ...buildingDefaults,
        [canonicalId]: { ...currentBuildingConfig, ...updates },
      },
    });
  };

  const updateCategory = (
    id: string,
    updates: Partial<TalkingToolCategory>
  ) => {
    const next = categories.map((c) =>
      c.id === id ? { ...c, ...updates } : c
    );
    onChange({ categories: next, buildingDefaults });
  };

  const addCategory = () => {
    const newCat: TalkingToolCategory = {
      id: crypto.randomUUID(),
      label: 'New Category',
      color: '#3b82f6',
      icon: 'MessageSquare',
      stems: [{ id: crypto.randomUUID(), text: 'New sentence stem...' }],
    };
    onChange({ categories: [...categories, newCat], buildingDefaults });
  };

  const removeCategory = (id: string) => {
    const next = categories.filter((c) => c.id !== id);
    onChange({ categories: next, buildingDefaults });
  };

  const addStem = (catId: string) => {
    const next = categories.map((c) =>
      c.id === catId
        ? {
            ...c,
            stems: [...c.stems, { id: crypto.randomUUID(), text: '' }],
          }
        : c
    );
    onChange({ categories: next, buildingDefaults });
  };

  const updateStem = (catId: string, stemId: string, value: string) => {
    const next = categories.map((c) => {
      if (c.id === catId) {
        const nextStems = c.stems.map((s) =>
          s.id === stemId ? { ...s, text: value } : s
        );
        return { ...c, stems: nextStems };
      }
      return c;
    });
    onChange({ categories: next, buildingDefaults });
  };

  // A picture can finish uploading after other edits, so it reads the newest categories.
  const latest = useRef({ categories, onChange, buildingDefaults });
  useLayoutEffect(() => {
    latest.current = { categories, onChange, buildingDefaults };
  });
  const setStemImage = (catId: string, stemId: string, imageUrl: string) => {
    const now = latest.current;
    now.onChange({
      categories: now.categories.map((c) =>
        c.id === catId
          ? {
              ...c,
              stems: c.stems.map((s) =>
                s.id === stemId ? { ...s, imageUrl } : s
              ),
            }
          : c
      ),
      buildingDefaults: now.buildingDefaults,
    });
  };

  const removeStem = (catId: string, stemId: string) => {
    const next = categories.map((c) => {
      if (c.id === catId) {
        const nextStems = c.stems.filter((s) => s.id !== stemId);
        return { ...c, stems: nextStems };
      }
      return c;
    });
    onChange({ categories: next, buildingDefaults });
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <SectionLabel
          as="h4"
          size="xs"
          weight="black"
          tone="faint"
          space="none"
        >
          Categories & Sentence Stems
        </SectionLabel>
        <Button
          onClick={addCategory}
          {...tourTypeAttr('admin.widget-config.add', 'talking-tool')}
          type="button"
          size="sm"
        >
          <Plus className="w-3.5 h-3.5" /> Add Category
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4">
        {categories.map((cat) => (
          <div
            key={cat.id}
            className="bg-white border-2 border-slate-200 rounded-2xl overflow-hidden shadow-xs"
          >
            {/* Category Header */}
            <div className="px-4 py-3 border-b border-slate-100 bg-slate-50 flex items-center gap-3">
              <IconPicker
                currentIcon={cat.icon}
                onSelect={(icon) => updateCategory(cat.id, { icon })}
                color="blue"
              />
              <input
                type="text"
                {...tourFieldAttr(
                  'admin.widget-config.field',
                  'talking-tool',
                  `label-${cat.id}`
                )}
                value={cat.label}
                onChange={(e) =>
                  updateCategory(cat.id, { label: e.target.value })
                }
                className="flex-1 bg-transparent border-none focus:ring-0 font-bold text-slate-800 p-0 text-sm"
                placeholder="Category Label"
              />
              <input
                type="color"
                {...tourFieldAttr(
                  'admin.widget-config.field',
                  'talking-tool',
                  `color-${cat.id}`
                )}
                value={cat.color}
                onChange={(e) =>
                  updateCategory(cat.id, { color: e.target.value })
                }
                className="w-6 h-6 rounded-sm cursor-pointer border-none bg-transparent"
              />
              <button
                onClick={() => removeCategory(cat.id)}
                {...tourFieldAttr(
                  'admin.widget-config.field',
                  'talking-tool',
                  `remove-${cat.id}`
                )}
                className="p-1.5 text-slate-400 hover:text-red-500 transition-colors"
                title="Remove Category"
                aria-label="Remove category"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>

            {/* Stems List */}
            <div
              className="p-4 space-y-2"
              role="group"
              aria-labelledby={`talking-tool-stems-label-${cat.id}`}
            >
              <SettingsLabel
                as="span"
                id={`talking-tool-stems-label-${cat.id}`}
              >
                Sentence Stems
              </SettingsLabel>
              {cat.stems.map((stem) => (
                <div key={stem.id} className="flex items-center gap-2 group">
                  <TalkingToolStemPicture
                    stemId={stem.id}
                    imageUrl={stem.imageUrl}
                    onPick={(url) => setStemImage(cat.id, stem.id, url)}
                  />
                  <TextField
                    anchor={tourFieldAttr(
                      'admin.widget-config.field',
                      'talking-tool',
                      `stem-${stem.id}`
                    )}
                    value={stem.text}
                    onChange={(v) => updateStem(cat.id, stem.id, v)}
                    placeholder="Enter sentence stem..."
                    size="sm"
                    className="flex-1"
                  />
                  <button
                    onClick={() => removeStem(cat.id, stem.id)}
                    {...tourFieldAttr(
                      'admin.widget-config.field',
                      'talking-tool',
                      `remove-stem-${stem.id}`
                    )}
                    className="p-1.5 text-slate-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all"
                    aria-label="Remove stem"
                    title="Remove stem"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
              <button
                onClick={() => addStem(cat.id)}
                {...tourFieldAttr(
                  'admin.widget-config.field',
                  'talking-tool',
                  `add-stem-${cat.id}`
                )}
                className="w-full py-2 mt-2 border-2 border-dashed border-slate-100 rounded-xl text-slate-400 hover:border-brand-blue-light hover:text-brand-blue-primary transition-all flex items-center justify-center gap-2 text-xxs font-bold uppercase"
              >
                <Plus className="w-3.5 h-3.5" /> Add Stem
              </button>
            </div>
          </div>
        ))}

        {categories.length === 0 && (
          <div className="py-12 flex flex-col items-center justify-center bg-white border-2 border-dashed border-slate-200 rounded-3xl text-slate-400">
            <MessageSquare className="w-12 h-12 mb-4 opacity-20" />
            <SectionLabel
              as="p"
              size="xs"
              weight="black"
              tone="inherit"
              space="none"
            >
              No categories defined
            </SectionLabel>
            <p className="text-xs mt-1">
              Add your first category to get started.
            </p>
          </div>
        )}
      </div>

      <div className="border-t border-slate-200 pt-6">
        <SectionLabel as="h4" size="xs" weight="black" tone="faint" space="lg">
          Student Discourse Set
        </SectionLabel>
        <BuildingSelector
          selectedId={selectedBuildingId}
          onSelect={setSelectedBuildingId}
          idPrefix="talking-tool-discourse-building"
          ariaLabel="Select building for its Student Discourse set"
        />
        <div
          role="tabpanel"
          aria-labelledby={`talking-tool-discourse-building-tab-${selectedBuildingId}`}
          className="bg-slate-50 p-5 rounded-2xl border border-slate-200 mt-3"
        >
          <TalkingToolDiscourseEditor
            key={canonicalId}
            content={buildingContent[canonicalId]}
            onChange={updateBuildingContent}
          />
        </div>
      </div>

      <div className="border-t border-slate-200 pt-6">
        <SectionLabel as="h4" size="xs" weight="black" tone="faint" space="lg">
          Appearance Defaults
        </SectionLabel>
        <BuildingSelector
          selectedId={selectedBuildingId}
          onSelect={setSelectedBuildingId}
          idPrefix="talking-tool-building"
          ariaLabel="Select building for Student Discourse appearance defaults"
        />
        <div
          role="tabpanel"
          aria-labelledby={`talking-tool-building-tab-${selectedBuildingId}`}
          className="bg-slate-50 p-5 rounded-2xl border border-slate-200 space-y-4 mt-3"
        >
          <p className="text-xs text-slate-500 font-bold">
            Set the default surface colour and opacity for new Student Discourse
            widgets in this building. Teachers can still change these per
            widget.
          </p>
          <div>
            <label
              htmlFor={`talking-tool-color-${selectedBuildingId}`}
              className="block text-xs font-bold text-slate-600 uppercase mb-2"
            >
              Default Surface Colour
            </label>
            <div
              {...tourFieldAttr(
                'admin.widget-config.field',
                'talking-tool',
                'cardColor'
              )}
            >
              <HexColorField
                id={`talking-tool-color-${selectedBuildingId}`}
                value={currentBuildingConfig.cardColor}
                onChange={(cardColor) => updateBuildingDefaults({ cardColor })}
                fallback="#ffffff"
                ariaLabel="Pick default Student Discourse surface colour"
              />
            </div>
          </div>
          <div>
            <label
              htmlFor={`talking-tool-opacity-${selectedBuildingId}`}
              className="block text-xs font-bold text-slate-600 uppercase mb-2"
            >
              Default Surface Opacity (
              {Math.round((currentBuildingConfig.cardOpacity ?? 1) * 100)}%)
            </label>
            <input
              id={`talking-tool-opacity-${selectedBuildingId}`}
              type="range"
              {...tourFieldAttr(
                'admin.widget-config.field',
                'talking-tool',
                'cardOpacity'
              )}
              min="0"
              max="1"
              step="0.05"
              value={currentBuildingConfig.cardOpacity ?? 1}
              onChange={(e) =>
                updateBuildingDefaults({
                  cardOpacity: parseFloat(e.target.value),
                })
              }
              className="w-full accent-brand-blue-primary"
              aria-label="Default Student Discourse surface opacity"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
