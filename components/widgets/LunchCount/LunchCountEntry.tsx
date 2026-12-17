import React from 'react';
import type { LunchCountConfig, WidgetData } from '@/types';
import { MiddleHighLunchCount } from './MiddleHighLunchCount';
import { LunchCountRedesign } from './redesign/RedesignedLunchCount';
import { isMiddleHighSite } from './redesign/lunchCountFormat';

// Middle/high sites get their own face; every other site gets the elementary face.
export const LunchCountWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => {
  const site = (widget.config as LunchCountConfig).schoolSite;
  if (isMiddleHighSite(site)) return <MiddleHighLunchCount widget={widget} />;
  return <LunchCountRedesign widget={widget} />;
};
