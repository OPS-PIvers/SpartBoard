import React from 'react';
import { compareNameText } from '@/utils/studentName';

interface StudentNameListProps {
  names: readonly string[];
  columnWidth?: string;
  className?: string;
  style?: React.CSSProperties;
  'aria-label'?: string;
}

export const StudentNameList: React.FC<StudentNameListProps> = ({
  names,
  columnWidth = '12em',
  className = '',
  style,
  'aria-label': ariaLabel,
}) => {
  const sorted = [...names].sort(compareNameText);
  if (sorted.length === 0) return null;
  return (
    <ul
      aria-label={ariaLabel}
      data-pii="true"
      className={`m-0 list-none p-0 text-slate-700 ${className}`}
      style={{ columnWidth, columnGap: '1.5em', ...style }}
    >
      {sorted.map((name, i) => (
        <li
          key={`${i}-${name}`}
          className="break-inside-avoid border-b border-slate-200/70 [overflow-wrap:anywhere]"
          style={{ paddingBlock: '0.2em' }}
        >
          {name}
        </li>
      ))}
    </ul>
  );
};
