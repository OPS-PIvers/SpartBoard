import { Button } from '@/components/common/Button';
import { tourFieldAttr } from '@/config/tourAnchors';
import React from 'react';
import { First5GlobalConfig } from '@/types';
import { DraftNumberField } from './DraftNumberField';
import { computeCurrentDayNumber, ROLLOVER_HOUR } from '@/utils/first5';

interface First5ConfigurationPanelProps {
  config: First5GlobalConfig;
  onChange: (newConfig: First5GlobalConfig) => void;
}

export const First5ConfigurationPanel: React.FC<
  First5ConfigurationPanelProps
> = ({ config, onChange }) => {
  const activeDayNumber = config.activeDayNumber ?? 0;
  const referenceDate = config.referenceDate ?? '';

  const now = new Date();
  const afterRollover = new Date(now);
  afterRollover.setHours(Math.max(now.getHours(), ROLLOVER_HOUR));

  const todaysDayNumber =
    activeDayNumber && referenceDate
      ? computeCurrentDayNumber(activeDayNumber, referenceDate, afterRollover)
      : null;

  const localTodayISO = new Date(
    now.getTime() - now.getTimezoneOffset() * 60000
  )
    .toISOString()
    .split('T')[0];

  const normalizeDayNumber = (num: number) => Math.max(1, Math.floor(num));

  const handleDayNumberChange = (num: number) => {
    onChange({
      ...config,
      activeDayNumber: normalizeDayNumber(num),
      referenceDate: localTodayISO,
    });
  };

  const handleResetToToday = () => {
    if (todaysDayNumber !== null) {
      onChange({
        ...config,
        activeDayNumber: Math.max(1, todaysDayNumber),
        referenceDate: localTodayISO,
      });
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <label
          htmlFor="first5-day-number"
          className="text-xxs font-bold text-slate-500 uppercase mb-2 block"
        >
          Today&apos;s Day Number
        </label>
        <div className="flex items-center gap-2">
          <DraftNumberField
            id="first5-day-number"
            min="1"
            value={todaysDayNumber ?? (activeDayNumber || undefined)}
            onCommit={handleDayNumberChange}
            normalize={normalizeDayNumber}
            placeholder="e.g. 777"
            {...tourFieldAttr(
              'admin.widget-config.field',
              'first-5',
              'activeDayNumber'
            )}
            className="w-32 px-4 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-brand-blue-primary outline-hidden text-sm"
          />
          {referenceDate && referenceDate !== localTodayISO && (
            <Button
              type="button"
              onClick={handleResetToToday}
              {...tourFieldAttr(
                'admin.widget-config.field',
                'first-5',
                'syncToToday'
              )}
              variant="secondary"
              textCase="sentence"
              size="sm"
            >
              Sync to Today
            </Button>
          )}
        </div>
        <p className="text-xxs text-slate-500 mt-1">
          Counts up each weekday. Fix it here if the site skips a day.
        </p>
      </div>

      {referenceDate && (
        <div className="text-xxs text-slate-500">
          Last set: {new Date(referenceDate + 'T00:00:00').toLocaleDateString()}{' '}
          (base #{activeDayNumber})
          {todaysDayNumber !== null &&
            todaysDayNumber !== activeDayNumber &&
            ` → auto-incremented to #${todaysDayNumber} today`}
        </div>
      )}

      <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg mt-4">
        <p className="text-xs text-amber-700">
          URL pattern:{' '}
          <code className="bg-amber-100 px-1 rounded-sm">
            edtomorrow.com/today/
            {todaysDayNumber ?? '???'}
            [j/p/s]
          </code>
        </p>
      </div>
    </div>
  );
};
