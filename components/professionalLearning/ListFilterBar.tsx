import React from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { Select } from '@/components/common/Select';
import { SearchField } from '@/components/common/SearchField';

export interface ListFilter {
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  label: string;
  anchor: TourAnchorAttrs;
  disabled?: boolean;
}

/** The search box and filters above every Professional Learning list, as on the Catalog. */
export const ListFilterBar: React.FC<{
  search: string;
  onSearch: (search: string) => void;
  placeholder: string;
  anchor: TourAnchorAttrs;
  clearAnchor: TourAnchorAttrs;
  filters?: ListFilter[];
}> = ({ search, onSearch, placeholder, anchor, clearAnchor, filters = [] }) => (
  <div className="flex flex-wrap gap-3">
    <SearchField
      className="min-w-64 flex-[2_1_16rem]"
      value={search}
      onChange={onSearch}
      placeholder={placeholder}
      ariaLabel={placeholder}
      anchor={anchor}
      clearAnchor={clearAnchor}
    />
    {filters.map((f) => (
      <Select
        key={f.label}
        value={f.value}
        onChange={f.onChange}
        options={f.options}
        aria-label={f.label}
        disabled={f.disabled}
        anchor={f.anchor}
        className="min-w-44 flex-[1_1_11rem]"
      />
    ))}
  </div>
);
