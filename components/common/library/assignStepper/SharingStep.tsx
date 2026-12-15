import React, { useId } from 'react';
import {
  resolveSharingPlc,
  type SharingStepContext,
  type SharingStepValue,
} from './SharingStep.format';
import { tourAttr } from '@/config/tourAnchors';
import { StepSubRows, StepToggleRow } from './QuizStepRows';
import { Select } from '@/components/common/Select';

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
          <Select
            id={selectId}
            value={effectivePlcId}
            onChange={(plcId) => onChange({ ...value, plcId })}
            anchor={tourAttr('sharing.plc-select')}
            className="w-56"
          >
            <option value="">Select a PLC…</option>
            {plcs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </StepSubRows>
      )}
    </div>
  );
};
