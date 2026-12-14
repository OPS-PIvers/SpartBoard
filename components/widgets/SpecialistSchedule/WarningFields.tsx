import React from 'react';
import { useConnectionsEnabled } from '@/hooks/useConnectionsEnabled';
import type { CustomRenderCtx } from '@/components/settings/schema/types';
import type { ScheduleItemWarning } from '@/types';
import {
  DEFAULT_WARNING,
  WARNING_MINUTES,
  WARNING_SOUNDS,
} from '@/components/widgets/Schedule/blockWarning';
import { playTimerAlert, resumeAudio } from '@/utils/timeToolAudio';
import { tourAttr } from '@/config/tourAnchors';
import { Select } from '@/components/common/Select';

// Warn-before-end choices for a block; shown only while Connections are on.
export const SpecialistWarningFields: React.FC<{
  ctx: CustomRenderCtx;
  idPrefix: string;
  warning: ScheduleItemWarning | undefined;
  hasEnd: boolean;
  onChange: (warning: ScheduleItemWarning | undefined) => void;
}> = ({ ctx, idPrefix, warning, hasEnd, onChange }) => {
  const connectionsOn = useConnectionsEnabled();
  if (!connectionsOn) return null;
  const t = (leaf: string, options?: Record<string, unknown>) =>
    ctx.t(`widgetSettings.specialist-schedule.${leaf}`, options);
  const active = hasEnd ? warning : undefined;

  return (
    <div className="grid grid-cols-2 gap-2">
      <div>
        <label
          htmlFor={`${idPrefix}-warn-minutes`}
          className="mb-1 block text-xxs font-semibold text-slate-600"
        >
          {t('warnBefore')}
        </label>
        <Select
          id={`${idPrefix}-warn-minutes`}
          size="sm"
          value={String(active?.minutes ?? 0)}
          disabled={!hasEnd}
          title={hasEnd ? undefined : t('warnNeedsEnd')}
          onChange={(value) => {
            const minutes = Number(value);
            onChange(
              minutes === 0
                ? undefined
                : {
                    sound: DEFAULT_WARNING.sound,
                    ...warning,
                    minutes,
                  }
            );
          }}
          anchor={tourAttr(
            'widget-settings.specialist-schedule.warn-minutes',
            ctx.widget.id,
            ctx.widget.type
          )}
          options={[
            { value: '0', label: t('warnOff') },
            ...WARNING_MINUTES.map((m) => ({
              value: String(m),
              label: t('warnMinutes', { count: m }),
            })),
          ]}
        />
      </div>
      <div>
        <label
          htmlFor={`${idPrefix}-warn-sound`}
          className="mb-1 block text-xxs font-semibold text-slate-600"
        >
          {t('warnSound')}
        </label>
        <Select
          id={`${idPrefix}-warn-sound`}
          size="sm"
          value={active?.sound ?? DEFAULT_WARNING.sound}
          disabled={!active}
          onChange={(sound) => {
            if (!active) return;
            onChange({ ...active, sound });
            void resumeAudio().then(() => playTimerAlert(sound));
          }}
          anchor={tourAttr(
            'widget-settings.specialist-schedule.warn-sound',
            ctx.widget.id,
            ctx.widget.type
          )}
          options={WARNING_SOUNDS.map((s) => ({ value: s, label: s }))}
        />
      </div>
    </div>
  );
};
