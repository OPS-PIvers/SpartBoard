import React from 'react';
import { useTranslation } from 'react-i18next';
import { useDashboardActions } from '@/context/dashboardCanvasStore';
import { WidgetData, TrafficConfig } from '@/types';
import { tourFieldAttr } from '@/config/tourAnchors';

import { WidgetLayout } from '../WidgetLayout';

export const TrafficLightWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const { updateWidget } = useDashboardActions();
  const { t } = useTranslation();
  const config = widget.config as TrafficConfig;

  const current = config.active ?? 'none';

  const toggle = (light: 'red' | 'yellow' | 'green') => {
    updateWidget(widget.id, {
      config: {
        ...config,
        active: current === light ? 'none' : light,
      },
    });
  };

  return (
    <WidgetLayout
      padding="p-0"
      content={
        <div className="flex items-center justify-center h-full w-full p-[min(4px,1cqmin)]">
          <div className="bg-slate-900/80 rounded-[2.5rem] shadow-inner flex flex-col items-center border-2 border-slate-700 p-[min(12px,3cqh)] gap-[min(12px,3cqh)] h-[95%] w-[95%] justify-center">
            <button
              {...tourFieldAttr('traffic-light.light', widget.type, 'red')}
              onClick={() => {
                toggle('red');
              }}
              aria-label={t('quizWhiteboard.canvas.color.red')}
              aria-pressed={current === 'red'}
              className={`rounded-full border-4 border-black/20 traffic-light light-red ${current === 'red' ? 'active bg-red-500 shadow-[0_0_20px_rgba(239,68,68,0.5)]' : 'bg-red-950/50'}`}
              style={{
                width: 'min(28cqh, 80cqw)',
                height: 'min(28cqh, 80cqw)',
                minWidth: 'min(40px, 20cqmin)',
                minHeight: 'min(40px, 20cqmin)',
              }}
            />
            <button
              {...tourFieldAttr('traffic-light.light', widget.type, 'yellow')}
              onClick={() => {
                toggle('yellow');
              }}
              aria-label={t('quizWhiteboard.canvas.color.yellow')}
              aria-pressed={current === 'yellow'}
              className={`rounded-full border-4 border-black/20 traffic-light light-yellow ${current === 'yellow' ? 'active bg-yellow-400 shadow-[0_0_20px_rgba(250,204,21,0.5)]' : 'bg-yellow-950/50'}`}
              style={{
                width: 'min(28cqh, 80cqw)',
                height: 'min(28cqh, 80cqw)',
                minWidth: 'min(40px, 20cqmin)',
                minHeight: 'min(40px, 20cqmin)',
              }}
            />
            <button
              {...tourFieldAttr('traffic-light.light', widget.type, 'green')}
              onClick={() => {
                toggle('green');
              }}
              aria-label={t('quizWhiteboard.canvas.color.green')}
              aria-pressed={current === 'green'}
              className={`rounded-full border-4 border-black/20 traffic-light light-green ${current === 'green' ? 'active bg-green-500 shadow-[0_0_20px_rgba(34,197,94,0.5)]' : 'bg-green-950/50'}`}
              style={{
                width: 'min(28cqh, 80cqw)',
                height: 'min(28cqh, 80cqw)',
                minWidth: 'min(40px, 20cqmin)',
                minHeight: 'min(40px, 20cqmin)',
              }}
            />
          </div>
        </div>
      }
    />
  );
};
