import React from 'react';
import { openOnRowClick } from '@/components/common/rowOpen';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

export const DataTable: React.FC<{
  head: string[];
  rows: React.ReactNode[][];
  caption?: string;
  align?: ('left' | 'right')[];
  onRowClick?: (row: number) => void;
}> = ({ head, rows, caption, align, onRowClick }) => {
  const right = (i: number) => (align ? align[i] === 'right' : i > 0);
  return (
    <table className="w-full text-sm">
      {caption && <caption className="sr-only">{caption}</caption>}
      <thead>
        <tr className="border-b border-slate-200">
          {head.map((h, i) => (
            <th
              key={h}
              scope="col"
              className={`py-2 text-xxs font-bold uppercase tracking-wider text-slate-500 ${i ? 'pl-4' : ''} ${right(i) ? 'text-right' : 'text-left'}`}
            >
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map((row, r) => (
          <tr
            key={r}
            className={onRowClick ? 'cursor-pointer' : undefined}
            onClick={
              onRowClick ? openOnRowClick(() => onRowClick(r)) : undefined
            }
          >
            {row.map((cell, i) => (
              <td
                key={i}
                className={`py-2 ${i ? 'pl-4 tabular-nums text-slate-600' : 'text-slate-800'} ${right(i) ? 'text-right' : ''}`}
              >
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
};

export const TableToggle: React.FC<{
  table: boolean;
  onToggle: () => void;
  anchor?: TourAnchorAttrs;
}> = ({ table, onToggle, anchor }) => (
  <button
    type="button"
    aria-pressed={table}
    onClick={onToggle}
    {...anchor}
    className="rounded-sm text-xs font-semibold text-slate-500 hover:text-slate-800 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/40"
  >
    {table ? 'Chart' : 'Table'}
  </button>
);
