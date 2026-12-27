import React from 'react';
import { useTranslation } from 'react-i18next';
import { TextField } from '@/components/common/TextField';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

export interface TimeRange {
  startTime: string;
  endTime: string;
}

export const TimeRangeFields: React.FC<{
  value: TimeRange;
  onChange: (fields: Partial<TimeRange>) => void;
  startError?: string;
  startAnchor: TourAnchorAttrs;
  endAnchor: TourAnchorAttrs;
}> = ({ value, onChange, startError, startAnchor, endAnchor }) => {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-2 gap-2">
      <TextField
        label={t('widgetSettings.specialist-schedule.startTime')}
        type="time"
        value={value.startTime}
        onChange={(startTime) => onChange({ startTime })}
        error={startError}
        anchor={startAnchor}
      />
      <TextField
        label={t('widgetSettings.specialist-schedule.endTime')}
        type="time"
        value={value.endTime}
        onChange={(endTime) => onChange({ endTime })}
        anchor={endAnchor}
      />
    </div>
  );
};
