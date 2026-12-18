import React from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

interface ChipSelectProps {
  face: React.ReactNode;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
  ariaLabel: string;
  title?: string;
  disabled?: boolean;
  anchor?: TourAnchorAttrs;
  className?: string;
  style?: React.CSSProperties;
  selectRef?: React.Ref<HTMLSelectElement>;
  dataAttrs?: Record<`data-${string}`, string>;
}

export const ChipSelect: React.FC<ChipSelectProps> = ({
  face,
  value,
  onChange,
  children,
  ariaLabel,
  title,
  disabled,
  anchor,
  className = '',
  style,
  selectRef,
  dataAttrs,
}) => (
  <span
    className={`relative has-[select:focus-visible]:outline-2 has-[select:focus-visible]:outline-offset-2 has-[select:focus-visible]:outline-brand-blue-primary ${className}`}
    style={style}
    title={title}
  >
    {face}
    <select
      ref={selectRef}
      {...anchor}
      {...dataAttrs}
      value={value}
      disabled={disabled}
      aria-label={ariaLabel}
      onChange={(e) => onChange(e.target.value)}
      className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0 disabled:cursor-not-allowed"
    >
      {children}
    </select>
  </span>
);
