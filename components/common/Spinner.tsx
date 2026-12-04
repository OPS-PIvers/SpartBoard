// The app's loading spinner: lucide Loader2 turning, at the sizes SpartBoard uses most.
import React from 'react';
import { Loader2 } from 'lucide-react';

export type SpinnerSize = 'xs' | 'sm' | 'md' | 'lg';

const SIZE_CLASS: Record<SpinnerSize, string> = {
  xs: 'w-3.5 h-3.5',
  sm: 'w-4 h-4',
  md: 'w-5 h-5',
  lg: 'w-8 h-8',
};

export interface SpinnerProps {
  size?: SpinnerSize;
  /** Colour classes, e.g. `text-slate-400`; the spinner inherits text colour otherwise. */
  className?: string;
  /** Read aloud when set; otherwise the spinner is decoration beside its own words. */
  label?: string;
}

export const Spinner: React.FC<SpinnerProps> = ({
  size = 'sm',
  className = '',
  label,
}) => (
  <Loader2
    className={`${SIZE_CLASS[size]} animate-spin ${className}`}
    role={label ? 'status' : undefined}
    aria-label={label}
    aria-hidden={label ? undefined : true}
  />
);
