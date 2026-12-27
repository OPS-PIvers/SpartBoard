import React from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import type { ChoiceOption } from '@/components/common/SettingsRow';

export type AssignTopSwitchOption<T extends string> = ChoiceOption<T>;

export function AssignTopSwitch<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
  anchor,
}: {
  value: T;
  onChange: (value: T) => void;
  options: AssignTopSwitchOption<T>[];
  ariaLabel: string;
  anchor?: TourAnchorAttrs;
}): React.ReactElement {
  return (
    <SegmentedControl
      role="radiogroup"
      fullWidth
      value={value}
      onChange={onChange}
      options={options}
      ariaLabel={ariaLabel}
      anchor={anchor}
    />
  );
}
