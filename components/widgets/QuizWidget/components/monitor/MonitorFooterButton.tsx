// The monitor and results footer button every assignment widget shares: an icon, a label and a spinner while busy.
import React from 'react';
import { Loader2 } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import {
  monitorFooterButtonStyle,
  monitorFooterIcon,
} from './monitorFooterStyles';

export type MonitorFooterTone = 'default' | 'primary' | 'danger';

const SHAPE =
  'inline-flex items-center whitespace-nowrap font-sans font-semibold rounded-md border transition-colors disabled:opacity-60';
const TONE: Record<MonitorFooterTone, string> = {
  default:
    'bg-white border-brand-gray-lighter text-brand-gray-dark hover:border-brand-blue-light',
  primary:
    'bg-brand-blue-primary border-brand-blue-primary hover:bg-brand-blue-light text-white',
  danger:
    'bg-white border-brand-gray-lighter text-brand-red-primary hover:border-brand-red-light',
};
const PRESSED =
  'bg-brand-blue-primary border-brand-blue-primary text-white hover:bg-brand-blue-light';

export const MonitorFooterButton: React.FC<{
  label: string;
  icon: React.ElementType;
  onClick: () => void;
  anchor: TourAnchorAttrs;
  tone?: MonitorFooterTone;
  /** A switch that is on, e.g. Show results while results show. */
  pressed?: boolean;
  busy?: boolean;
  disabled?: boolean;
  title?: string;
  className?: string;
}> = ({
  label,
  icon: Icon,
  onClick,
  anchor,
  tone = 'default',
  pressed,
  busy,
  disabled,
  title,
  className = '',
}) => {
  const colored = tone !== 'default' || pressed;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy === true || disabled === true}
      title={title}
      aria-pressed={pressed}
      {...anchor}
      className={`${SHAPE} ${pressed ? PRESSED : TONE[tone]} ${className}`}
      style={monitorFooterButtonStyle}
    >
      {busy ? (
        <Loader2
          aria-hidden
          className="animate-spin"
          style={monitorFooterIcon}
        />
      ) : (
        <Icon
          aria-hidden
          className={colored ? undefined : 'text-brand-blue-primary'}
          style={monitorFooterIcon}
        />
      )}
      {label}
    </button>
  );
};
