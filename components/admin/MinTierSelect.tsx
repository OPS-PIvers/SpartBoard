import React from 'react';
import { tourAttr } from '@/config/tourAnchors';
import type { UserTier } from '@/types';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Select } from '@/components/common/Select';

/**
 * "Minimum tier" selector shared by the Global Permissions and Feature
 * Permissions managers (docs/wide-distro-plan.md Phase 3). Maps the
 * `minTier?: UserTier` permission field to a four-option dropdown —
 * "None" round-trips to an absent field so pre-tier docs stay untouched
 * until an admin explicitly picks a tier.
 *
 * NOTE: callers persist with `setDoc(..., permission)`; Firestore rejects
 * explicit `undefined` values, so save paths must strip an undefined
 * `minTier` before writing (both managers do).
 */
const TIER_OPTIONS: { value: '' | UserTier; label: string }[] = [
  { value: '', label: 'None (all tiers)' },
  { value: 'free', label: 'Free' },
  { value: 'org', label: 'Org members' },
  { value: 'internal', label: 'Internal staff only (orono.k12.mn.us)' },
];

interface MinTierSelectProps {
  value: UserTier | undefined;
  onChange: (minTier: UserTier | undefined) => void;
}

export const MinTierSelect: React.FC<MinTierSelectProps> = ({
  value,
  onChange,
}) => (
  <div className="text-left">
    <SectionLabel size="xs" space="md">
      Minimum tier
    </SectionLabel>
    <Select
      value={value ?? ''}
      anchor={tourAttr('admin.access.min-tier')}
      title="Users below this tier are denied (free < org < internal). Admins always bypass."
      onChange={(next) => onChange(next === '' ? undefined : next)}
      className="max-w-xs"
    >
      {TIER_OPTIONS.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </Select>
  </div>
);
