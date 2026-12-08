import React from 'react';
import { Minus, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { tourFieldAttr } from '@/config/tourAnchors';
import { SectionLabel } from '@/components/common/SectionLabel';

interface GroupSizeStepperProps {
  value: number;
  onChange: (next: number) => void;
  min?: number;
  max?: number;
  /** Short label rendered above the value (e.g. "HOME", "EXPERT", "SIZE"). */
  label?: string;
  /** Tooltip + accessible name for the whole control. */
  title: string;
  /** When set, the label becomes a button that switches what the value means. */
  onLabelClick?: () => void;
  /** Tooltip + accessible name for the label button. */
  labelTitle?: string;
  tourProps?: Record<string, string>;
  /** Field key for the minus, plus and label buttons' tour anchors. */
  tourField?: string;
}

export const GroupSizeStepper: React.FC<GroupSizeStepperProps> = ({
  value,
  onChange,
  min = 2,
  max = 20,
  label,
  title,
  onLabelClick,
  labelTitle,
  tourProps,
  tourField,
}) => {
  const { t } = useTranslation();
  const decrement = () => onChange(Math.max(min, value - 1));
  const increment = () => onChange(Math.min(max, value + 1));
  const atMin = value <= min;
  const atMax = value >= max;

  return (
    <div
      role="group"
      aria-label={title}
      title={title}
      {...tourProps}
      className="flex items-stretch bg-white/80 border border-slate-200 rounded-full overflow-hidden shadow-xs shrink-0"
      style={{ height: 'clamp(40px, 10cqmin, 72px)' }}
    >
      <button
        type="button"
        onClick={decrement}
        disabled={atMin}
        {...(tourField
          ? tourFieldAttr('random.group-size-down', 'random', tourField)
          : {})}
        className="flex items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
        style={{
          width: 'clamp(28px, 7cqmin, 48px)',
        }}
        aria-label={t('widgets.random.stepperDecrease', {
          name: title,
          defaultValue: 'Decrease {{name}}',
        })}
      >
        <Minus
          style={{
            width: 'clamp(12px, 3.5cqmin, 22px)',
            height: 'clamp(12px, 3.5cqmin, 22px)',
          }}
        />
      </button>
      <div
        className="flex flex-col items-center justify-center"
        style={{
          paddingLeft: 'clamp(4px, 0.5cqmin, 8px)',
          paddingRight: 'clamp(4px, 0.5cqmin, 8px)',
          minWidth: 'clamp(28px, 6cqmin, 44px)',
        }}
      >
        {label &&
          (onLabelClick ? (
            <button
              type="button"
              onClick={onLabelClick}
              {...(tourField
                ? tourFieldAttr('random.group-size-mode', 'random', tourField)
                : {})}
              title={labelTitle}
              aria-label={labelTitle}
              className="uppercase tracking-wider text-slate-500 font-bold leading-none rounded-sm bg-slate-100 hover:bg-slate-200 transition-colors"
              style={{
                fontSize:
                  'calc(clamp(9px, 1.8cqmin, 12px) * var(--widget-text-scale, 1))',
                padding: '1px clamp(3px, 0.8cqmin, 6px)',
              }}
            >
              {label}
            </button>
          ) : (
            <SectionLabel
              as="span"
              size="inherit"
              tracking="wider"
              tone="faint"
              block={false}
              className="leading-none"
              style={{
                fontSize:
                  'calc(clamp(9px, 1.8cqmin, 12px) * var(--widget-text-scale, 1))',
              }}
            >
              {label}
            </SectionLabel>
          ))}
        <span
          className="font-bold font-mono text-slate-700 tabular-nums leading-tight"
          style={{
            fontSize:
              'calc(clamp(14px, 3.5cqmin, 22px) * var(--widget-text-scale, 1))',
          }}
        >
          {value}
        </span>
      </div>
      <button
        type="button"
        onClick={increment}
        disabled={atMax}
        {...(tourField
          ? tourFieldAttr('random.group-size-up', 'random', tourField)
          : {})}
        className="flex items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
        style={{
          width: 'clamp(28px, 7cqmin, 48px)',
        }}
        aria-label={t('widgets.random.stepperIncrease', {
          name: title,
          defaultValue: 'Increase {{name}}',
        })}
      >
        <Plus
          style={{
            width: 'clamp(12px, 3.5cqmin, 22px)',
            height: 'clamp(12px, 3.5cqmin, 22px)',
          }}
        />
      </button>
    </div>
  );
};
