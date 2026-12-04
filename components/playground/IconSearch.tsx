// D18: find a lucide icon by name.
import React, { useMemo, useState } from 'react';
import { icons, type LucideIcon } from 'lucide-react';
import { SearchField } from '@/components/common/SearchField';

const ALL = Object.keys(icons).sort();
const LIMIT = 48;

interface Props {
  onPick: (name: string) => void;
  autoFocus?: boolean;
  /** How many matches to show. */
  limit?: number;
  /** Makes each icon draggable onto the canvas. */
  onDragIcon?: (e: React.DragEvent, name: string) => void;
}

export const IconSearch: React.FC<Props> = ({
  onPick,
  autoFocus,
  limit = LIMIT,
  onDragIcon,
}) => {
  const [q, setQ] = useState('');
  const matches = useMemo(() => {
    const term = q.trim().toLowerCase().replace(/[\s-]/g, '');
    const hits = term ? ALL.filter((n) => n.toLowerCase().includes(term)) : ALL;
    return hits.slice(0, limit);
  }, [q, limit]);
  return (
    <div className="flex flex-col gap-2">
      <SearchField
        value={q}
        onChange={setQ}
        placeholder="Search icons"
        ariaLabel="Search icons"
        autoFocus={autoFocus}
      />
      {matches.length === 0 ? (
        <p className="px-1 text-xs text-slate-500">No icons match.</p>
      ) : (
        <div className="grid grid-cols-6 gap-1">
          {matches.map((name) => {
            const Icon = (icons as Record<string, LucideIcon>)[name];
            return (
              <button
                // no-tour-anchor: one button per search result, nothing a tour walks to
                key={name}
                type="button"
                title={name}
                aria-label={name}
                onClick={() => onPick(name)}
                draggable={!!onDragIcon}
                onDragStart={onDragIcon && ((e) => onDragIcon(e, name))}
                className="flex h-8 items-center justify-center rounded-md text-slate-700 hover:bg-slate-100"
              >
                <Icon className="h-4 w-4" aria-hidden />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
