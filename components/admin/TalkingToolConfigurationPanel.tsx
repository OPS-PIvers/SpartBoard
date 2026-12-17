import { tourFieldAttr } from '@/config/tourAnchors';
import React from 'react';
import { BuildingTalkingToolContent, TalkingToolGlobalConfig } from '@/types';
import { TalkingToolDiscourseEditor } from './TalkingToolDiscourseEditor';
import { TalkingToolCategoriesEditor } from './TalkingToolCategoriesEditor';
import { DEFAULT_TALKING_TOOL_CATEGORIES } from '@/config/talkingToolData';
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

  return (
    <div className="space-y-6">
      <SectionLabel as="h4" size="xs" weight="black" tone="faint" space="none">
        Categories & Sentence Stems
      </SectionLabel>

      <TalkingToolCategoriesEditor
        categories={categories}
        onChange={(next) => onChange({ categories: next, buildingDefaults })}
      />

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
            defaultCategories={categories}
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
