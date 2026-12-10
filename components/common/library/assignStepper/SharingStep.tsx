import React, { useId } from 'react';
import {
  resolveSharingPlc,
  type SharingStepContext,
  type SharingStepValue,
} from './SharingStep.format';
import { tourAttr } from '@/config/tourAnchors';
import { StepSubRows, StepToggleRow } from './QuizStepRows';

interface SharingStepProps extends SharingStepContext {
  value: SharingStepValue;
  onChange: (next: SharingStepValue) => void;
}

export const SharingStep: React.FC<SharingStepProps> = ({
  value,
  onChange,
  plcs,
}) => {
  const selectId = useId();
  if (plcs.length === 0) return null;

  const effectivePlcId = resolveSharingPlc(value, plcs)?.id ?? '';
  const label =
    plcs.length === 1
      ? `Share results with ${plcs[0].name}`
      : 'Share results with a PLC';

  return (
    <div className="space-y-2">
      <StepToggleRow
        label={label}
        checked={value.plcMode}
        onChange={(plcMode) => onChange({ ...value, plcMode })}
        anchor={tourAttr('sharing.plc-toggle')}
      />
      {value.plcMode && plcs.length > 1 && (
        <StepSubRows>
          <label htmlFor={selectId} className="sr-only">
            PLC
          </label>
          <select
            id={selectId}
            value={effectivePlcId}
            onChange={(e) => onChange({ ...value, plcId: e.target.value })}
            {...tourAttr('sharing.plc-select')}
            className="h-8 w-56 px-2 bg-white border border-slate-300 rounded-lg text-sm text-slate-800 focus:outline-hidden focus:border-brand-blue-primary"
          >
            <option value="">Select a PLC…</option>
            {plcs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </StepSubRows>
      )}
    </div>
  );
};
