import React, { useContext } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { useAdminBuildings } from '@/hooks/useAdminBuildings';
import { canonicalBuildingId } from '@/config/buildings';
import { handleRadioGroupKeyDown } from './radioGroupKeyNav';
import { WidgetData } from '@/types';

interface WidgetBuildingToggleProps {
  widget: WidgetData;
  updateWidget: (id: string, updates: Partial<WidgetData>) => void;
}

export const WidgetBuildingToggle: React.FC<WidgetBuildingToggleProps> = ({
  widget,
  updateWidget,
}) => {
  const auth = useContext(AuthContext);
  const selectedBuildings = auth?.selectedBuildings ?? [];
  const BUILDINGS = useAdminBuildings();

  const canonicalSelected = new Set(
    selectedBuildings.map((id) => canonicalBuildingId(id))
  );
  const userBuildings = BUILDINGS.filter((b) => canonicalSelected.has(b.id));

  if (userBuildings.length < 2) return null;

  const widgetBuildingCanonical = widget.buildingId
    ? canonicalBuildingId(widget.buildingId)
    : undefined;
  const effectiveBuildingId =
    widgetBuildingCanonical &&
    userBuildings.some((b) => b.id === widgetBuildingCanonical)
      ? widgetBuildingCanonical
      : userBuildings[0]?.id;

  const selectBuilding = (building: (typeof userBuildings)[number]) => {
    if (building.id === effectiveBuildingId) return;
    updateWidget(widget.id, { buildingId: building.id });
  };

  return (
    <div
      className="flex items-center bg-slate-200/80 rounded-lg p-0.5 shrink-0"
      role="radiogroup"
      aria-label="Building"
      onKeyDown={(e) =>
        handleRadioGroupKeyDown(e, userBuildings, selectBuilding)
      }
    >
      {userBuildings.map((building) => {
        const isActive = building.id === effectiveBuildingId;
        return (
          <button
            key={building.id}
            type="button"
            role="radio"
            aria-checked={isActive}
            aria-label={`${building.gradeLabel} – ${building.name}`}
            title={building.name}
            tabIndex={isActive ? 0 : -1}
            onClick={() => selectBuilding(building)}
            className={`px-2 py-0.5 text-xxs font-bold rounded-md transition-all ${
              isActive
                ? 'bg-white text-slate-700 shadow-xs'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            {building.gradeLabel}
          </button>
        );
      })}
    </div>
  );
};
