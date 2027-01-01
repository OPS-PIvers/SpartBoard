import React from 'react';
import { X } from 'lucide-react';
import { FullscreenToggleButton } from './FullscreenToggleButton';
import { PopOutToggleButton } from './PopOutToggleButton';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { IconButton } from '@/components/common/IconButton';

interface ModalHeaderProps {
  title?: React.ReactNode;
  titleId?: string;
  eyebrow?: React.ReactNode;
  subtitle?: React.ReactNode;
  accent?: string;
  actions?: React.ReactNode;
  onClose?: () => void;
  closeAttrs?: TourAnchorAttrs;
  closeLabel?: string;
  closeDisabled?: boolean;
  fullscreen?: boolean;
  onFullscreenToggle?: () => void;
  poppedOut?: boolean;
  onPopOutToggle?: () => void;
  leading?: React.ReactNode;
  square?: boolean;
  className?: string;
}

export const ModalHeader: React.FC<ModalHeaderProps> = ({
  title,
  titleId,
  eyebrow,
  subtitle,
  accent,
  actions,
  onClose,
  closeAttrs,
  closeLabel = 'Close',
  closeDisabled,
  fullscreen = false,
  onFullscreenToggle,
  poppedOut = false,
  onPopOutToggle,
  square = false,
  leading,
  className = '',
}) => (
  <div
    data-modal-header=""
    className={`flex items-center gap-3 px-6 py-3.5 shrink-0 text-white ${accent ? '' : 'bg-brand-blue-primary'} ${square ? 'flex-wrap' : 'rounded-t-2xl'} ${className}`}
    style={accent ? { backgroundColor: accent } : undefined}
  >
    {leading}
    {/* Full-page headers drop their actions to a second line before the title is cut off. */}
    <div className={`flex flex-col min-w-0 flex-1 ${square ? 'basis-48' : ''}`}>
      {eyebrow && (
        <div className="text-xxs font-black uppercase tracking-widest text-white/75">
          {eyebrow}
        </div>
      )}
      {typeof title === 'string'
        ? title && (
            <h3
              id={titleId}
              className="font-black text-lg leading-snug text-white break-words"
            >
              {title}
            </h3>
          )
        : title}
      {subtitle !== undefined && subtitle !== null && subtitle !== '' && (
        <div className="text-xs mt-0.5 text-white/80">{subtitle}</div>
      )}
    </div>
    {actions && (
      <div className="flex items-center gap-2 shrink-0">{actions}</div>
    )}
    {onPopOutToggle && (
      <PopOutToggleButton poppedOut={poppedOut} onToggle={onPopOutToggle} />
    )}
    {onFullscreenToggle && (
      <FullscreenToggleButton
        fullscreen={fullscreen}
        onToggle={onFullscreenToggle}
        onAccent
      />
    )}
    {onClose && (
      <IconButton
        icon={<X size={20} />}
        label={closeLabel}
        disabled={closeDisabled}
        variant="on-dark"
        size="sm"
        className="shrink-0"
        onClick={onClose}
        {...closeAttrs}
      />
    )}
  </div>
);
