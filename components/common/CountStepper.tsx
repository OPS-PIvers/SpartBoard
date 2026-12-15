import React from 'react';
import { Minus, Plus } from 'lucide-react';
import { SectionLabel } from './SectionLabel';

type AttrBag = Record<string, string>;

interface CountStepperProps {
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
  tourProps?: AttrBag;
  /** Accessible names for the minus and plus buttons. */
  decreaseLabel: string;
  increaseLabel: string;
  /** Tour anchors for the minus, plus and label buttons. */
  decreaseProps?: AttrBag;
  increaseProps?: AttrBag;
  labelButtonProps?: AttrBag;
  disabled?: boolean;
  /** Shrinks further on small widget faces. */
  compact?: boolean;
}

/** Scaled minus / value / plus pill for widget faces. */
export const CountStepper: React.FC<CountStepperProps> = ({
  value,
  onChange,
  min = 2,
  max = 20,
  label,
  title,
  onLabelClick,
  labelTitle,
  tourProps,
  decreaseLabel,
  increaseLabel,
  decreaseProps,
  increaseProps,
  labelButtonProps,
  disabled = false,
  compact = false,
}) => {
  const height = compact
    ? 'clamp(28px, 11cqmin, 64px)'
    : 'clamp(40px, 10cqmin, 72px)';
  const sideWidth = compact
    ? 'clamp(20px, 6cqmin, 44px)'
    : 'clamp(28px, 7cqmin, 48px)';
  const iconSize = compact
    ? 'clamp(10px, 3.5cqmin, 20px)'
    : 'clamp(12px, 3.5cqmin, 22px)';
  const valueSize = compact
    ? 'clamp(12px, 4.5cqmin, 22px)'
    : 'clamp(14px, 3.5cqmin, 22px)';
  const decrement = () => onChange(Math.max(min, value - 1));
  const increment = () => onChange(Math.min(max, value + 1));
  const atMin = disabled || value <= min;
  const atMax = disabled || value >= max;

  return (
    <div
      role="group"
      aria-label={title}
      title={title}
      {...tourProps}
      className="flex items-stretch bg-white/80 border border-slate-200 rounded-full overflow-hidden shadow-xs shrink-0"
      style={{ height }}
    >
      <button
        type="button"
        onClick={decrement}
        disabled={atMin}
        {...decreaseProps}
        className="flex items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
        style={{
          width: sideWidth,
        }}
        aria-label={decreaseLabel}
      >
        <Minus
          style={{
            width: iconSize,
            height: iconSize,
          }}
        />
      </button>
      <div
        className="flex flex-col items-center justify-center"
        style={{
          paddingLeft: 'clamp(4px, 0.5cqmin, 8px)',
          paddingRight: 'clamp(4px, 0.5cqmin, 8px)',
          minWidth: compact
            ? 'clamp(18px, 5cqmin, 40px)'
            : 'clamp(28px, 6cqmin, 44px)',
        }}
      >
        {label &&
          (onLabelClick ? (
            <button
              type="button"
              onClick={onLabelClick}
              {...labelButtonProps}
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
            fontSize: `calc(${valueSize} * var(--widget-text-scale, 1))`,
          }}
        >
          {value}
        </span>
      </div>
      <button
        type="button"
        onClick={increment}
        disabled={atMax}
        {...increaseProps}
        className="flex items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
        style={{
          width: sideWidth,
        }}
        aria-label={increaseLabel}
      >
        <Plus
          style={{
            width: iconSize,
            height: iconSize,
          }}
        />
      </button>
    </div>
  );
};
