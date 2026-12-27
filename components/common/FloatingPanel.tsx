import React, { HTMLAttributes } from 'react';

interface FloatingPanelProps extends HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  overflow?: 'hidden' | 'visible';
}

export const FloatingPanel: React.FC<FloatingPanelProps> = ({
  children,
  className = '',
  padding = 'md',
  overflow = 'visible',
  ...props
}) => {
  const baseStyles =
    'z-popover animate-in fade-in zoom-in-95 duration-200 border shadow-xl';

  const paddingStyles = {
    none: 'p-0',
    sm: 'p-1.5',
    md: 'p-3',
    lg: 'p-4',
  };

  const computedClass = `${baseStyles} bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 ${paddingStyles[padding]} rounded-2xl overflow-${overflow} ${className}`;

  return (
    <div className={computedClass} {...props}>
      {children}
    </div>
  );
};
