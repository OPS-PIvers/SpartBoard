import React, { useMemo } from 'react';
import type { CustomRenderCtx } from '@/components/settings/schema/types';
import type { RecessGearConfig, WeatherConfig } from '@/types';
import { useDashboard } from '@/context/useDashboard';
import { tourAttr } from '@/config/tourAnchors';
import { Select } from '@/components/common/Select';

export const RecessWeatherSourceField: React.FC<{
  ctx: CustomRenderCtx;
}> = ({ ctx }) => {
  const { activeDashboard } = useDashboard();
  const config = ctx.config as unknown as RecessGearConfig;
  const weatherWidgets = useMemo(
    () =>
      activeDashboard?.widgets.filter((widget) => widget.type === 'weather') ??
      [],
    [activeDashboard?.widgets]
  );

  return (
    <div
      id={ctx.id}
      role="group"
      aria-labelledby={ctx.labelId}
      aria-describedby={ctx.describedBy}
      className="flex flex-col gap-2"
    >
      <Select
        size="sm"
        value={config.linkedWeatherWidgetId ?? ''}
        disabled={weatherWidgets.length === 0}
        onChange={(id) =>
          ctx.updateConfig({ linkedWeatherWidgetId: id || null })
        }
        anchor={tourAttr(
          'widget-settings.recess-gear.linked-weather',
          ctx.widget.id,
          ctx.widget.type
        )}
        options={[
          { value: '', label: ctx.t('widgetSettings.recessGear.autoSelect') },
          ...weatherWidgets.map((weatherWidget) => ({
            value: weatherWidget.id,
            label: ctx.t('widgetSettings.recessGear.weatherAt', {
              location:
                (weatherWidget.config as WeatherConfig).locationName ??
                ctx.t('widgetSettings.recessGear.classroom'),
            }),
          })),
        ]}
      />
    </div>
  );
};
