import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { pieceMarker } from '@/utils/pieceMarker';

export interface ScaledEmptyStateProps {
  icon: LucideIcon;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  className?: string;
  iconClassName?: string;
  titleClassName?: string;
  subtitleClassName?: string;
  iconSize?: string;
  subtitleSize?: string;
  titleSize?: string;
  art?: React.ReactNode;
}

export const ScaledEmptyState: React.FC<ScaledEmptyStateProps> = ({
  icon: Icon,
  title,
  subtitle,
  action,
  className = '',
  iconClassName = 'text-slate-300',
  titleClassName = 'text-slate-200',
  subtitleClassName = 'text-slate-300',
  iconSize = 'min(48px, 15cqmin)',
  subtitleSize = 'min(12px, 3cqmin)',
  titleSize = 'min(14px, 4cqmin)',
  art,
}) => {
  return (
    <div
      {...pieceMarker('ScaledEmptyState', { title, subtitle })}
      className={`flex flex-col items-center justify-center h-full w-full text-center select-none ${className}`}
      style={{ gap: '2cqmin', padding: '4cqmin' }}
    >
      <div
        className={iconClassName}
        style={{
          width: iconSize,
          height: iconSize,
        }}
      >
        {art ?? (
          <Icon aria-hidden="true" style={{ width: '100%', height: '100%' }} />
        )}
      </div>
      <div className="flex flex-col" style={{ gap: '0.5cqmin' }}>
        <p
          className={`font-black uppercase tracking-widest ${titleClassName}`}
          style={{
            fontSize: `calc(${titleSize} * var(--widget-text-scale, 1))`,
          }}
        >
          {title}
        </p>
        {subtitle && (
          <p
            className={`leading-tight ${subtitleClassName}`}
            style={{
              fontSize: `calc(${subtitleSize} * var(--widget-text-scale, 1))`,
            }}
          >
            {subtitle}
          </p>
        )}
      </div>
      {action}
    </div>
  );
};
