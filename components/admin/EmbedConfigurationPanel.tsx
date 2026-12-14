import { Button } from '@/components/common/Button';
import { TextField } from '@/components/common/TextField';
import React, { useState, useMemo } from 'react';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { useBuildingSelection } from '@/hooks/useBuildingSelection';
import {
  canonicalBuildingId,
  canonicalizeBuildingKeyedRecord,
} from '@/config/buildings';
import { BuildingSelector } from './BuildingSelector';
import { EmbedGlobalConfig, BuildingEmbedDefaults } from '@/types';
import { Plus, Trash2, Settings2 } from 'lucide-react';
import { Toggle } from '@/components/common/Toggle';
import { Card } from '@/components/common/Card';
import { tourFieldAttr, tourTypeAttr } from '@/config/tourAnchors';
import { IconButton } from '@/components/common/IconButton';

interface EmbedConfigurationPanelProps {
  config: EmbedGlobalConfig;
  onChange: (newConfig: EmbedGlobalConfig) => void;
}

export const EmbedConfigurationPanel: React.FC<
  EmbedConfigurationPanelProps
> = ({ config, onChange }) => {
  const BUILDINGS = useAdminBuildings();
  const [selectedBuildingId, setSelectedBuildingId] =
    useBuildingSelection(BUILDINGS);
  const [newUrl, setNewUrl] = useState('');
  // useAdminBuildings() can return a legacy long-form id; key buildingDefaults off the canonical id.
  const canonicalId = canonicalBuildingId(selectedBuildingId);

  const buildingDefaults = useMemo(
    () => canonicalizeBuildingKeyedRecord(config.buildingDefaults ?? {}),
    [config.buildingDefaults]
  );

  const currentBuildingConfig = useMemo(
    () =>
      buildingDefaults[canonicalId] ?? {
        buildingId: canonicalId,
        hideUrlField: false,
        whitelistUrls: [],
      },
    [buildingDefaults, canonicalId]
  );

  const handleUpdateBuilding = (updates: Partial<BuildingEmbedDefaults>) => {
    const currentDefaults = buildingDefaults;
    const currentConfig = currentDefaults[canonicalId] ?? {
      buildingId: canonicalId,
      hideUrlField: false,
      whitelistUrls: [],
    };

    onChange({
      ...config,
      buildingDefaults: {
        ...currentDefaults,
        [canonicalId]: {
          ...currentConfig,
          ...updates,
        },
      },
    });
  };

  const handleAddUrl = () => {
    if (!newUrl.trim()) return;

    // basic validation to just get the domain if they entered a full URL
    let domainToAdd = newUrl.trim().toLowerCase();
    try {
      if (
        domainToAdd.startsWith('http://') ||
        domainToAdd.startsWith('https://')
      ) {
        const parsedUrl = new URL(domainToAdd);
        domainToAdd = parsedUrl.hostname;
      }
    } catch (_e) {
      // Fallback to literal if invalid URL, e.g., if they just typed "example.com"
    }

    const whitelist = currentBuildingConfig.whitelistUrls ?? [];
    if (!whitelist.includes(domainToAdd)) {
      handleUpdateBuilding({
        whitelistUrls: [...whitelist, domainToAdd],
      });
    }
    setNewUrl('');
  };

  const handleRemoveUrl = (urlToRemove: string) => {
    const whitelist = currentBuildingConfig.whitelistUrls ?? [];
    handleUpdateBuilding({
      whitelistUrls: whitelist.filter((u) => u !== urlToRemove),
    });
  };

  return (
    <div className="space-y-6">
      {/* Building Selector */}
      <div>
        <label className="text-xxs font-bold text-slate-500 uppercase mb-2 block flex items-center gap-2">
          <Settings2 className="w-3 h-3" /> Configure Building Embed Defaults
        </label>
        <BuildingSelector
          selectedId={selectedBuildingId}
          onSelect={setSelectedBuildingId}
        />
      </div>

      <Card rounded="xl" shadow="none" className="bg-slate-50 space-y-4">
        <p className="text-xxs text-slate-500 leading-tight">
          Users in{' '}
          <b>{BUILDINGS.find((b) => b.id === selectedBuildingId)?.name}</b> will
          have the following Embed widget settings:
        </p>

        {/* Toggle Allow URL */}
        <div className="flex items-center justify-between p-3 bg-white border border-slate-200 rounded-lg">
          <div>
            <h4 className="text-sm font-bold text-slate-700">
              Allow Website URL Mode
            </h4>
            <p className="text-xxs text-slate-500">
              When disabled, users can only use custom HTML code embeds.
            </p>
          </div>
          <Toggle
            label="Allow Website URL Mode"
            checked={!(currentBuildingConfig.hideUrlField ?? false)}
            onChange={(checked) =>
              handleUpdateBuilding({ hideUrlField: !checked })
            }
            anchor={tourFieldAttr(
              'admin.widget-config.field',
              'embed',
              'hideUrlField'
            )}
          />
        </div>

        {/* Whitelist Manager */}
        <div className="space-y-3">
          <label className="text-xs font-bold text-slate-700 block">
            Whitelisted Domains
          </label>
          <p className="text-xxs text-slate-500 leading-tight">
            Skip the embed check for these domains.
          </p>

          <div className="flex gap-2">
            <TextField
              anchor={tourFieldAttr(
                'admin.widget-config.field',
                'embed',
                'newUrl'
              )}
              value={newUrl}
              onChange={setNewUrl}
              onKeyDown={(e) => e.key === 'Enter' && handleAddUrl()}
              placeholder="e.g. example.com"
              size="sm"
              className="flex-1"
            />
            <Button
              {...tourTypeAttr('admin.widget-config.add', 'embed')}
              onClick={handleAddUrl}
              type="button"
              textCase="sentence"
              size="sm"
            >
              <Plus className="w-3 h-3" /> Add Domain
            </Button>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg max-h-48 overflow-y-auto custom-scrollbar">
            {(currentBuildingConfig.whitelistUrls ?? []).length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-400 italic">
                No custom domains whitelisted yet.
              </div>
            ) : (
              (currentBuildingConfig.whitelistUrls ?? []).map((domain) => (
                <div
                  key={domain}
                  className="flex items-center justify-between p-2 hover:bg-slate-50 border-b border-slate-100 last:border-b-0"
                >
                  <span className="text-xs font-medium text-slate-700">
                    {domain}
                  </span>
                  <IconButton
                    icon={<Trash2 className="w-3.5 h-3.5" />}
                    label={`Remove ${domain}`}
                    variant="danger-hover"
                    size="sm"
                    shape="tight"
                    {...tourFieldAttr(
                      'admin.widget-config.field',
                      'embed',
                      `remove-${domain}`
                    )}
                    onClick={() => handleRemoveUrl(domain)}
                  />
                </div>
              ))
            )}
          </div>
        </div>
      </Card>
    </div>
  );
};
