import { Button } from '@/components/common/Button';
import React, { useState } from 'react';
import { tourAttr } from '@/config/tourAnchors';
import { SUPPORT_RUN_MAX_MINUTES } from '@/utils/supportStaff/contract';

const body = {
  fontSize: 'calc(min(12px, 4cqmin) * var(--widget-text-scale, 1))',
};

/** The minutes field that Add time opens. */
export const AddTimeForm: React.FC<{
  busy: boolean;
  onAdd: (minutes: number) => void;
  onCancel: () => void;
}> = ({ busy, onAdd, onCancel }) => {
  const [minutes, setMinutes] = useState('5');
  const whole = Number(minutes);
  const ok =
    Number.isInteger(whole) && whole >= 1 && whole <= SUPPORT_RUN_MAX_MINUTES;
  return (
    <form
      className="flex flex-wrap items-center"
      style={{ gap: 'min(8px, 2cqmin)' }}
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onAdd(whole);
      }}
    >
      <label
        className="flex items-center font-sans text-brand-gray-dark"
        style={{ ...body, gap: 'min(6px, 1.5cqmin)' }}
      >
        Minutes
        <input
          type="number"
          min={1}
          max={SUPPORT_RUN_MAX_MINUTES}
          step={1}
          value={minutes}
          onChange={(e) => setMinutes(e.target.value)}
          {...tourAttr('caseload.run-minutes')}
          className="w-20 rounded-md border border-brand-gray-lighter bg-white px-2 py-1 tabular-nums"
        />
      </label>
      <Button
        type="submit"
        disabled={!ok || busy}
        {...tourAttr('caseload.run-add-time')}
        textCase="sentence"
        size="sm"
        className="min-h-[32px]"
        style={body}
      >
        Add time
      </Button>
      <button
        type="button"
        onClick={onCancel}
        {...tourAttr('caseload.run-cancel')}
        className="min-h-[32px] rounded-md px-2 font-sans font-semibold text-brand-gray-dark hover:bg-brand-gray-lightest"
        style={body}
      >
        Cancel
      </button>
    </form>
  );
};
