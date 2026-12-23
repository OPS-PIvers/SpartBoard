import React, { useId, useRef } from 'react';
import { useDialogFocus } from './useDialogFocus';

interface AlertOverlayProps {
  className: string;
  icon: React.ReactNode;
  title: React.ReactNode;
  detail?: React.ReactNode;
  body: React.ReactNode;
  takesFocus?: boolean;
  children: React.ReactNode;
}

export const AlertOverlay: React.FC<AlertOverlayProps> = ({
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
  useDialogFocus({ open: takesFocus, rootRef });
  return (
    <div
      ref={rootRef}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      className={`inset-0 flex flex-col items-center justify-center p-6 text-center backdrop-blur-xs ${className}`}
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
