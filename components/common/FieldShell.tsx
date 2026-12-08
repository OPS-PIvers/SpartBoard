import React from 'react';
import {
  FIELD_ERROR_CLASS,
  FIELD_HINT_CLASS,
  FIELD_LABEL_CLASS,
} from './fieldStyles';

export interface FieldShellProps {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  /** Id of the control the label names. */
  htmlFor?: string;
  /** Id for the hint or error line, so the control can point at it. */
  messageId?: string;
  children: React.ReactNode;
  className?: string;
}

/** Label above a control with a hint or error line below. */
export const FieldShell: React.FC<FieldShellProps> = ({
  label,
  hint,
  error,
  required,
  htmlFor,
  messageId,
  children,
  className = '',
}) => {
  const labelContent = (
    <>
      {label}
      {required && <span className="text-brand-red ml-0.5">*</span>}
    </>
  );
  return (
    <div className={`space-y-1.5 ${className}`}>
      {htmlFor ? (
        <label htmlFor={htmlFor} className={FIELD_LABEL_CLASS}>
          {labelContent}
        </label>
      ) : (
        <div className={FIELD_LABEL_CLASS}>{labelContent}</div>
      )}
      {children}
      {error ? (
        <p id={messageId} className={FIELD_ERROR_CLASS}>
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className={FIELD_HINT_CLASS}>
          {hint}
        </p>
      ) : null}
    </div>
  );
};
