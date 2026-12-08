import React from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { pieceMarker } from '@/utils/pieceMarker';

export interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
  /** `scaled` sizes from the widget's container (cqmin) and hides the ON/OFF text. */
  size?: 'xs' | 'sm' | 'md' | 'scaled';
  /**
   * Accessible label for the toggle (required for screen readers).
   * Rendered as aria-label on the switch element.
   */
  label?: string;
  /**
   * Tailwind class for the active background color.
   * Defaults to 'bg-brand-blue-primary'.
   */
  activeColor?: string;
  /**
   * Whether to show "ON" and "OFF" labels inside the toggle.
   * Defaults to true.
   */
  showLabels?: boolean;
  /**
   * Visual style variant.
   * 'standard' - Opaque background (default)
   * 'transparent' - Semi-transparent background for dark containers
   */
  variant?: 'standard' | 'transparent';
  /** Live-tour anchor attrs. */
  anchor?: TourAnchorAttrs;
  id?: string;
  describedBy?: string;
  testId?: string;
}

export const Toggle: React.FC<ToggleProps> = ({
  checked,
  onChange,
  disabled = false,
  className = '',
  size = 'md',
  label,
  activeColor = 'bg-brand-blue-primary',
  showLabels = true,
  variant = 'standard',
  anchor,
  id,
  describedBy,
  testId,
}) => {
  const sizes = {
    scaled: {
      button: '',
      knob: '',
      translate: '',
      padding: '',
      labels: '',
    },
    xs: {
      button: 'w-8 h-4',
      knob: 'w-3 h-3',
      translate: 'translate-x-4',
      padding: 'top-0.5 left-0.5',
      labels: 'px-1',
    },
    sm: {
      button: 'w-10 h-5',
      knob: 'w-3 h-3',
      translate: 'translate-x-5',
      padding: 'top-1 left-1',
      labels: 'px-1.5',
    },
    md: {
      button: 'w-11 h-6',
      knob: 'w-4 h-4',
      translate: 'translate-x-5',
      padding: 'top-1 left-1',
      labels: 'px-1.5',
    },
  };

  const currentSize = sizes[size];
  const scaled = size === 'scaled';
  const edge = 'min(2px, 0.7cqmin)';
  const inactiveColor =
    variant === 'transparent' ? 'bg-white/30' : 'bg-slate-300';

  return (
    <button
      {...pieceMarker('Toggle', {
        checked,
        size,
        label,
        showLabels,
        variant,
        disabled,
      })}
      {...anchor}
      id={id}
      data-testid={testId}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      style={
        scaled
          ? { width: 'min(36px, 12cqmin)', height: 'min(20px, 7cqmin)' }
          : undefined
      }
      className={`
        ${currentSize.button}
        rounded-full relative transition-colors duration-200 ease-in-out
        focus:outline-hidden focus:ring-2 focus:ring-offset-2 focus:ring-brand-blue-primary
        ${checked ? activeColor : inactiveColor}
        ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
        ${className}
        shrink-0
      `}
    >
      {/* State Labels */}
      {showLabels && !scaled && (
        <span
          className={`absolute inset-0 flex items-center justify-between ${currentSize.labels} pointer-events-none select-none`}
        >
          <span
            className={`text-xxxs font-black leading-none text-white transition-opacity duration-200 ${
              checked ? 'opacity-100' : 'opacity-0'
            }`}
          >
            ON
          </span>
          <span
            className={`text-xxxs font-black leading-none transition-opacity duration-200 ${
              variant === 'transparent' ? 'text-white' : 'text-slate-900'
            } ${!checked ? 'opacity-100' : 'opacity-0'}`}
          >
            OFF
          </span>
        </span>
      )}

      <span
        className={`
          absolute ${currentSize.padding}
          bg-white rounded-full shadow transition-transform duration-200 ease-in-out
          ${currentSize.knob}
          ${checked ? currentSize.translate : 'translate-x-0'}
        `}
        style={
          scaled
            ? {
                top: edge,
                left: edge,
                width: 'min(16px, 5.6cqmin)',
                height: 'min(16px, 5.6cqmin)',
                transform: checked
                  ? 'translateX(min(16px, 5cqmin))'
                  : undefined,
              }
            : undefined
        }
      />
    </button>
  );
};
