import React from 'react';
import { Loader2 } from 'lucide-react';
import { pieceMarker } from '@/utils/pieceMarker';

export type SpinnerSize = 'xxs' | 'xs' | 'sm' | 'md' | 'ml' | 'lg' | 'xl';
export type SpinnerTone = 'current' | 'muted' | 'brand' | 'onDark';

const SIZE_CLASS: Record<SpinnerSize, string> = {
  xxs: 'w-3 h-3',
  xs: 'w-3.5 h-3.5',
  sm: 'w-4 h-4',
  md: 'w-5 h-5',
  ml: 'w-6 h-6',
  lg: 'w-8 h-8',
  xl: 'w-10 h-10',
};

const TONE_CLASS: Record<SpinnerTone, string> = {
  current: '',
  muted: 'text-slate-400',
  brand: 'text-brand-blue-primary',
  onDark: 'text-white/80',
};

export interface SpinnerProps {
  size?: SpinnerSize;
  tone?: SpinnerTone;
  layout?: 'inline' | 'block';
  text?: string;
  label?: string;
  className?: string;
  style?: React.CSSProperties;
}

export const Spinner: React.FC<SpinnerProps> = ({
  size,
  tone,
  layout = 'inline',
  text,
  className = '',
  label,
  style,
}) => {
  const block = layout === 'block';
  const shownSize = size ?? (block ? 'ml' : 'sm');
  const shownTone = tone ?? (block ? 'brand' : 'current');
  const icon = (
    <Loader2
      className={`${SIZE_CLASS[shownSize]} ${TONE_CLASS[shownTone]} animate-spin ${block ? '' : className}`}
      style={style}
      role={!block && label ? 'status' : undefined}
      aria-label={!block ? label : undefined}
      aria-hidden={block || !label ? true : undefined}
    />
  );
  if (!block) return icon;
  return (
    <div
      {...pieceMarker('Spinner', {
        size: shownSize,
        tone: shownTone,
        layout,
        text,
      })}
      role="status"
      aria-label={label ?? text ?? 'Loading'}
      className={`flex h-full w-full flex-col items-center justify-center gap-2 py-8 ${className}`}
    >
      {icon}
      {text && <p className="text-sm font-medium text-slate-500">{text}</p>}
    </div>
  );
};
