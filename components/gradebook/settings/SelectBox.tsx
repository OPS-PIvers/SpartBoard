import React from 'react';
import { ChevronDown } from 'lucide-react';
import { FIELD } from './settingsFields';

/** Native select drawn like the prototype: no system arrow, a slate chevron. */
export const SelectBox: React.FC<
  React.SelectHTMLAttributes<HTMLSelectElement> & { wrapClassName?: string }
> = ({
  className = '',
  wrapClassName = 'flex-1 min-w-0 max-w-[320px]',
  children,
  ...rest
}) => (
  <span className={`relative inline-flex ${wrapClassName}`}>
    <select
      className={`${FIELD} w-full cursor-pointer appearance-none pr-[30px] disabled:cursor-default ${className}`}
      {...rest}
    >
      {children}
    </select>
    <ChevronDown
      size={16}
      aria-hidden
      className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-slate-400"
    />
  </span>
);
