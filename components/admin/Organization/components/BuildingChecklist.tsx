import React from 'react';
import { Checkbox } from '@/components/common/Checkbox';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import type { BuildingRecord } from '@/types/organization';
import { PlainText } from './primitives';

export const BuildingChecklist: React.FC<{
  buildings: BuildingRecord[];
  selected: string[];
  setSelected: React.Dispatch<React.SetStateAction<string[]>>;
  idPrefix: string;
  anchorFor: (buildingId: string) => TourAnchorAttrs;
  heightClassName: string;
  emptyText?: string;
}> = ({
  buildings,
  selected,
  setSelected,
  idPrefix,
  anchorFor,
  heightClassName,
  emptyText,
}) => (
  <div
    role="group"
    aria-label="Buildings"
    className={`${heightClassName} overflow-y-auto rounded-lg border border-slate-300 bg-white divide-y divide-slate-100`}
  >
    {emptyText && buildings.length === 0 && (
      <div className="px-3 py-4 text-sm text-slate-500">{emptyText}</div>
    )}
    {buildings.map((b) => {
      const inputId = `${idPrefix}-${b.id}`;
      return (
        <label
          key={b.id}
          htmlFor={inputId}
          className="flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          <Checkbox
            anchor={anchorFor(b.id)}
            id={inputId}
            checked={selected.includes(b.id)}
            onChange={(checked) =>
              setSelected((prev) =>
                checked ? [...prev, b.id] : prev.filter((id) => id !== b.id)
              )
            }
          />
          <span className="flex-1 break-words">{b.name}</span>
          <PlainText className="text-xs">{b.grades}</PlainText>
        </label>
      );
    })}
  </div>
);
