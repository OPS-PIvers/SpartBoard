import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { RosterBellPeriod } from '@/types';
import type { BuildingBellPeriodOption } from '@/utils/bellSchedule';
import type { EpochWindow, PeriodRoster } from '@/utils/periodPlan';
import { tourFieldAttr } from '@/config/tourAnchors';
import { Select } from '@/components/common/Select';

export interface AssignPeriodAccessContext {
  /** Every bell period in the teacher's buildings, for the inline tag prompt. */
  bellOptions: BuildingBellPeriodOption[];
  /** The roster's bell times on `date`, from its tagged building schedule. */
  bellWindow: (roster: PeriodRoster, date: Date) => EpochWindow | null;
  onTagRoster: (
    rosterId: string,
    bellPeriod: RosterBellPeriod
  ) => Promise<void> | void;
}

const bellKey = (b: RosterBellPeriod): string =>
  `${b.buildingId}|${b.periodId}`;

export const TagPrompt: React.FC<{
  roster: PeriodRoster;
  context: AssignPeriodAccessContext;
  /** Position among the untagged classes shown, for the tour anchor. */
  rowIndex: number;
}> = ({ roster, context, rowIndex }) => {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  if (context.bellOptions.length === 0) return null;
  return (
    <label className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
      {t('assignTargeting.periodTagPrompt', 'Which period is {{name}}?', {
        name: roster.name,
      })}
      <Select
        value=""
        disabled={saving}
        anchor={tourFieldAttr(
          'assign-periods.tag-roster',
          'assign',
          `row-${rowIndex + 1}`
        )}
        onChange={async (value) => {
          const pick = context.bellOptions.find((o) => bellKey(o) === value);
          if (!pick) return;
          setSaving(true);
          try {
            await context.onTagRoster(roster.id, {
              buildingId: pick.buildingId,
              periodId: pick.periodId,
            });
          } finally {
            setSaving(false);
          }
        }}
        size="xs"
        className="w-auto"
      >
        <option value="">
          {t('assignTargeting.periodTagPick', 'Pick a period')}
        </option>
        {context.bellOptions.map((o) => (
          <option key={bellKey(o)} value={bellKey(o)}>
            {o.label}
          </option>
        ))}
      </Select>
    </label>
  );
};
