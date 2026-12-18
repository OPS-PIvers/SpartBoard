import React, { useContext } from 'react';
import { GradebookContext } from './GradebookContext';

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
