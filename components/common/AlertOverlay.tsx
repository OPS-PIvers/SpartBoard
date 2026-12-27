import React, { useId, useRef } from 'react';
import { useInertBehind } from '@/hooks/useInertBehind';
import { useDialogFocus } from './useDialogFocus';

interface AlertOverlayProps {
  layer: 'page' | 'panel';
  className: string;
  icon: React.ReactNode;
  title: React.ReactNode;
  detail?: React.ReactNode;
  body: React.ReactNode;
  takesFocus?: boolean;
  children: React.ReactNode;
}

export const AlertOverlay: React.FC<AlertOverlayProps> = ({
  layer,
  className,
  icon,
  title,
  detail,
  body,
  takesFocus = true,
  children,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const id = useId();
  const within = layer === 'page' ? 'page' : 'parent';
  useInertBehind(rootRef, takesFocus ? within : 'nothing');
  useDialogFocus({ open: takesFocus, rootRef });
  return (
    <div
      ref={rootRef}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      className={`${
        layer === 'page' ? 'fixed z-quiz-lock' : 'absolute z-overlay'
      } inset-0 flex flex-col items-center justify-center p-6 text-center backdrop-blur-xs ${className}`}
    >
      {icon}
      <h2 id={`${id}-title`} className="mb-4 text-4xl font-black text-white">
        {title}
      </h2>
      {detail}
      <div id={`${id}-body`} className="contents">
        {body}
      </div>
      {children}
    </div>
  );
};
