import React, { useState } from 'react';
import type { CustomRenderCtx } from '@/components/settings/schema/types';
import { resolveLabel } from '@/components/settings/renderer/resolveLabel';

const CustomRosterFieldImpl: React.FC<CustomRenderCtx> = ({
  config,
  widget,
  updateConfig,
  t,
  id,
  labelId,
  describedBy,
}) => {
  const roster = Array.isArray(config.roster)
    ? (config.roster as string[])
    : [];
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? roster.join('\n');
  return (
    // no-tour-anchor: the field row around it already carries the settings.field anchor
    <textarea
      id={id}
      value={value}
      aria-labelledby={labelId}
      aria-describedby={describedBy}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={(e) => {
        updateConfig({
          roster: e.target.value
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
        });
        setDraft(null);
      }}
      placeholder={resolveLabel(t, widget.type, 'rosterPlaceholder')}
      rows={8}
      className="w-full p-3 text-xs bg-white border border-slate-200 rounded-2xl outline-hidden resize-none leading-relaxed"
    />
  );
};

export const CustomRosterField = React.memo(CustomRosterFieldImpl);
CustomRosterField.displayName = 'CustomRosterField';
