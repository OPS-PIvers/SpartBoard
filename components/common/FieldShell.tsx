import React, { cloneElement, isValidElement, useId } from 'react';
import { SectionLabel } from './SectionLabel';
import { FIELD_ERROR_CLASS, FIELD_HINT_CLASS } from './fieldStyles';

export interface FieldShellProps {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  htmlFor?: string;
  messageId?: string;
  children: React.ReactNode;
  className?: string;
}

interface ControlProps {
  id?: string;
  label?: string;
  'aria-label'?: string;
}

const NATIVE_CONTROLS = new Set(['input', 'select', 'textarea']);

const unnamedControl = (
  children: React.ReactNode
): React.ReactElement<ControlProps> | null => {
  const only = React.Children.toArray(children);
  if (only.length !== 1 || !isValidElement<ControlProps>(only[0])) return null;
  const control = only[0];
  if (typeof control.type === 'string' && !NATIVE_CONTROLS.has(control.type))
    return null;
  if (control.type === React.Fragment) return null;
  return control.props.label || control.props['aria-label'] ? null : control;
};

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
  const generatedId = useId();
  const control = htmlFor ? null : unnamedControl(children);
  const controlId = control ? (control.props.id ?? generatedId) : htmlFor;
  const labelContent = (
    <>
      {label}
      {required && <span className="text-brand-red ml-0.5">*</span>}
    </>
  );
  return (
    <div className={`space-y-1.5 ${className}`}>
      <SectionLabel
        as={controlId ? 'label' : 'span'}
        htmlFor={controlId}
        size="xs"
        weight="semibold"
        tracking="wide"
        tone="strong"
        space="none"
      >
        {labelContent}
      </SectionLabel>
      {control ? cloneElement(control, { id: controlId }) : children}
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
