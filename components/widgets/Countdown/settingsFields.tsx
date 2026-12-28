import React from 'react';
import type { CustomRenderCtx } from '@/components/settings/schema/types';
import type { CountdownConfig } from '@/types';
import { formatStoredDate, parseLocalDateInput } from './utils';

export type CountdownDateKey = 'startDate' | 'eventDate';

export const CountdownDateField: React.FC<{
  ctx: CustomRenderCtx;
  field: CountdownDateKey;
}> = ({ ctx, field }) => {
  const config = ctx.config as unknown as CountdownConfig;
  const value = formatStoredDate(config[field]);

  const handleChange = (nextValue: string) => {
    const date = parseLocalDateInput(nextValue);
    if (!date) return;
    ctx.updateConfig({ [field]: date.toISOString() });
  };

  return (
    <div
      id={ctx.id}
      role="group"
      aria-labelledby={ctx.labelId}
      aria-describedby={ctx.describedBy}
    >
      {/* no-tour-anchor: the settings field row is already anchored */}
      <input
        id={`${ctx.id}-input`}
        type="date"
        value={value}
        onChange={(event) => handleChange(event.target.value)}
        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary"
      />
    </div>
  );
};
