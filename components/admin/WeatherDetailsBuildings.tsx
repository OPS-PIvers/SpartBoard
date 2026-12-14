import React, { useContext } from 'react';
import { SettingsRow } from '@/components/common/SettingsRow';
import { tourFieldAttr } from '@/config/tourAnchors';
import { canonicalBuildingId } from '@/config/buildings';
import { AuthContext } from '@/context/AuthContextValue';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import type { WeatherGlobalConfig } from '@/types';

/** Which buildings' teachers may turn on weather details. */
export const WeatherDetailsBuildings: React.FC<{
  config: WeatherGlobalConfig;
  onChange: (config: WeatherGlobalConfig) => void;
}> = ({ config, onChange }) => {
  // Read without throwing: the panel also renders outside AuthProvider in tests.
  const auth = useContext(AuthContext);
  const buildings = useAdminBuildings();
  if (!auth?.canAccessFeature('weather-details')) return null;

  const allowed = new Set(
    (config.detailsBuildingIds ?? []).map(canonicalBuildingId)
  );
  const setAllowed = (buildingId: string, on: boolean) => {
    const next = new Set(allowed);
    if (on) next.add(buildingId);
    else next.delete(buildingId);
    onChange({
      ...config,
      detailsBuildingIds: buildings
        .map((b) => canonicalBuildingId(b.id))
        .filter((id) => next.has(id)),
    });
  };

  return (
    <div>
      <label className="text-xxs font-bold text-slate-500 uppercase mb-1 block">
        Weather Details
      </label>
      <div className="bg-white rounded-lg border border-slate-200 divide-y divide-slate-100">
        {buildings.map((building) => {
          const id = canonicalBuildingId(building.id);
          return (
            <SettingsRow
              key={id}
              className="px-2 py-1.5"
              labelClassName="text-xs font-semibold text-slate-700"
              label={
                <>
                  {building.name}
                  <span className="ml-1.5 font-normal text-slate-500">
                    {building.gradeLabel}
                  </span>
                </>
              }
              ariaLabel={`Weather details at ${building.name}`}
              toggle={{
                checked: allowed.has(id),
                onChange: (on) => setAllowed(id, on),
                size: 'xs',
                showLabels: false,
                anchor: tourFieldAttr(
                  'admin.widget-config.field',
                  'weather',
                  `detailsBuilding-${id}`
                ),
              }}
            />
          );
        })}
      </div>
    </div>
  );
};
