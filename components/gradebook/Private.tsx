import React, { useContext } from 'react';
import { GradebookContext } from './GradebookContext';

/** Blurs a name or score while the gradebook's privacy is on (D23); Analysis has no privacy mode. */
export const Private: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => {
  const privacy = useContext(GradebookContext)?.privacy ?? false;
  return (
    <span
      className={`${privacy ? 'blur-[6px] select-none' : ''} ${className}`}
      aria-hidden={privacy || undefined}
    >
      {children}
    </span>
  );
};
