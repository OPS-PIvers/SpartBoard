import React from 'react';
import { Building2, Globe } from 'lucide-react';
import { SettingsLabel } from '@/components/common/SettingsLabel';
import type { Building } from '@/config/buildings';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

export const LibraryBuildingPicker: React.FC<{
  buildings: Building[];
  selected: string[];
  setSelected: React.Dispatch<React.SetStateAction<string[]>>;
  labelId: string;
  anchorFor: (buildingId: string) => TourAnchorAttrs;
  selectedClassName: string;
  selectedGradeClassName: string;
}> = ({
  buildings,
  selected,
  setSelected,
  labelId,
  anchorFor,
  selectedClassName,
  selectedGradeClassName,
}) => (
  <div>
    <SettingsLabel as="span" id={labelId}>
      Available To
    </SettingsLabel>
    <p className="text-xs text-slate-500 mb-2">None selected means everyone.</p>
    <div
      role="group"
      aria-labelledby={labelId}
      className="grid grid-cols-2 gap-1.5 mb-2"
    >
      {buildings.map((building) => {
        const isSelected = selected.includes(building.id);
        return (
          <button
            // no-tour-anchor: callers pass their own anchor through `anchorFor`
            {...anchorFor(building.id)}
            key={building.id}
            type="button"
            onClick={() =>
              setSelected((prev) =>
                prev.includes(building.id)
                  ? prev.filter((id) => id !== building.id)
                  : [...prev, building.id]
              )
            }
            aria-pressed={isSelected}
            className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-left text-xs font-bold transition-colors ${
              isSelected
                ? selectedClassName
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
            }`}
          >
            <Building2 className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{building.name}</span>
            <span
              className={`ml-auto text-xxs font-normal ${isSelected ? selectedGradeClassName : 'text-slate-500'}`}
            >
              {building.gradeLabel}
            </span>
          </button>
        );
      })}
    </div>
    {selected.length === 0 && (
      <div className="flex items-center gap-2 px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-700 font-bold">
        <Globe className="w-4 h-4 shrink-0" />
        Visible to teachers in all buildings
      </div>
    )}
  </div>
);
