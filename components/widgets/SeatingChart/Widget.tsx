import React from 'react';
import { WidgetData } from '@/types';
import { SeatingChartV2 } from './v2/SeatingChartV2';

export const SeatingChartWidget: React.FC<{ widget: WidgetData }> = ({
  widget,
}) => <SeatingChartV2 widget={widget} />;
