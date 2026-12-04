import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { pieceMarker } from '@/utils/pieceMarker';

interface ScaledEmptyStateProps {
  icon: LucideIcon;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
  className?: string;
  iconClassName?: string;
  titleClassName?: string;
  subtitleClassName?: string;
  /** Override the default `min(48px, 15cqmin)` icon size — for empty states
   * scoped to a sub-panel container rather than the full widget, where the
   * default cqmin coefficient (tuned for whole-widget scope) would resolve
   * larger than intended. */
  iconSize?: string;
  /** Override the default `min(12px, 3cqmin)` subtitle size, e.g. for projector-legible text. */
  subtitleSize?: string;
  /** Override the default `min(14px, 4cqmin)` title size. */
  titleSize?: string;
  /** Drawn in the icon's box instead of `icon`, e.g. Sparty. */
  art?: React.ReactNode;
}

/**
 * A container-query-scaled empty state for widgets.
 *
 * All sizing uses `cqmin` (the smaller of container width/height)
 * so the content automatically scales when the widget is resized.
 *
 * Override `iconClassName`, `titleClassName`, or `subtitleClassName` to theme
 * per widget background (defaults are slate tones for dark widgets).
 *
 * Usage:
 *   <ScaledEmptyState icon={Clock} title="No Schedule" subtitle="Flip to add items." />
 */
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
