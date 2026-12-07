import React from 'react';
import { useTranslation } from 'react-i18next';
import { useHoldButton } from '../useHoldButton';

type ScoreHoldButtonProps = Omit<
  React.ButtonHTMLAttributes<HTMLButtonElement>,
  'onClick' | 'type'
> & {
  onTap: () => void;
  /** When set, holding the button opens the custom amount keypad. */
  onHold?: () => void;
};

export const ScoreHoldButton: React.FC<ScoreHoldButtonProps> = ({
  onTap,
  onHold,
  className = '',
  title,
  ...rest
}) => {
  const { t } = useTranslation();
  const handlers = useHoldButton(onTap, onHold);
  return (
    <button
      type="button"
      {...rest}
      {...handlers}
      title={onHold ? t('widgets.scoreboard.holdForAmount') : title}
      className={
        onHold
          ? `${className} [-webkit-touch-callout:none] [-webkit-tap-highlight-color:transparent]`
          : className
      }
    />
  );
};
