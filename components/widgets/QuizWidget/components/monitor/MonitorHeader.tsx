import React from 'react';
import { ArrowLeft } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { CLASS_STATUS_WORD, type MonitorClassStatus } from './classStatusWords';

export type MonitorHeaderStatus = 'live' | 'paused' | 'ended';

const PILL: Record<MonitorHeaderStatus, { label: string; cls: string }> = {
  live: { label: 'Live', cls: 'bg-white text-brand-blue-primary' },
  paused: { label: 'Paused', cls: 'bg-black/20 text-white' },
  ended: { label: 'Ended', cls: 'bg-black/20 text-white' },
};

export const MonitorHeader: React.FC<{
  title: string;
  status: MonitorHeaderStatus;
  classStatus?: MonitorClassStatus;
  label?: string;
  onBack?: () => void;
  backAnchor: TourAnchorAttrs;
  accent?: string;
  paddingRight?: number | string;
  hidePill?: boolean;
  actions?: React.ReactNode;
}> = ({
  title,
  status,
  classStatus,
  label,
  accent,
  onBack,
  backAnchor,
  paddingRight = 'min(12px, 3cqmin)',
  hidePill = false,
  actions,
}) => {
  const pill = classStatus
    ? {
        label: CLASS_STATUS_WORD[classStatus],
        cls: PILL[classStatus === 'open' ? 'live' : 'paused'].cls,
      }
    : PILL[status];
  const bright = classStatus ? classStatus === 'open' : status === 'live';
  return (
    <div
      className="flex items-center bg-brand-blue-primary text-white shrink-0"
      style={{
        ...(accent ? { backgroundColor: accent } : {}),
        gap: 'min(8px, 2cqmin)',
        paddingBlock: 'min(10px, 2.5cqmin)',
        paddingLeft: 'min(12px, 3cqmin)',
        paddingRight,
      }}
    >
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          {...backAnchor}
          className="relative touch-target-expand rounded-md hover:bg-white/15 transition-colors"
          style={{ padding: 'min(4px, 1cqmin)' }}
        >
          <ArrowLeft
            style={{
              width: 'min(16px, 5cqmin)',
              height: 'min(16px, 5cqmin)',
            }}
          />
        </button>
      )}
      <p
        className="font-sans font-semibold truncate flex-1"
        style={{
          fontSize: 'calc(min(14px, 5cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        {title}
      </p>
      {actions}
      {!hidePill && (
        <span
          className={`shrink-0 rounded-full font-sans font-semibold uppercase tracking-wider ${pill.cls}`}
          style={{
            ...(accent && bright ? { color: accent } : {}),
            fontSize: 'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
            padding: 'min(2px, 0.5cqmin) min(8px, 2cqmin)',
          }}
        >
          {label ?? pill.label}
        </span>
      )}
    </div>
  );
};
