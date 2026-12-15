import React from 'react';
import { useTranslation } from 'react-i18next';
import { tourFieldAttr } from '@/config/tourAnchors';
import { CountStepper } from '@/components/common/CountStepper';

interface GroupSizeStepperProps {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  label?: string;
  title: string;
  onLabelClick?: () => void;
  labelTitle?: string;
  tourProps?: Record<string, string>;
  /** Field key for the minus, plus and label buttons' tour anchors. */
  tourField?: string;
}

export const GroupSizeStepper: React.FC<GroupSizeStepperProps> = ({
  tourField,
  ...props
}) => {
  const { t } = useTranslation();
  return (
    <CountStepper
      {...props}
      decreaseLabel={t('widgets.random.stepperDecrease', {
        name: props.title,
        defaultValue: 'Decrease {{name}}',
      })}
      increaseLabel={t('widgets.random.stepperIncrease', {
        name: props.title,
        defaultValue: 'Increase {{name}}',
      })}
      decreaseProps={
        tourField
          ? tourFieldAttr('random.group-size-down', 'random', tourField)
          : undefined
      }
      increaseProps={
        tourField
          ? tourFieldAttr('random.group-size-up', 'random', tourField)
          : undefined
      }
      labelButtonProps={
        tourField
          ? tourFieldAttr('random.group-size-mode', 'random', tourField)
          : undefined
      }
    />
  );
};
