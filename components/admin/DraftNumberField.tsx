import React, { useState } from 'react';

type Props = Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'type'
> & {
  value: number | undefined;
  onCommit: (n: number) => void;
  onInvalid?: () => void;
  normalize?: (n: number) => number;
};

export const DraftNumberField: React.FC<Props> = ({
  value,
  onCommit,
  onInvalid,
  normalize,
  onBlur,
  ...rest
}) => {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    // no-tour-anchor: callers pass their anchor through rest props
    <input
      {...rest}
      type="number"
      value={draft ?? String(value ?? '')}
      onChange={(e) => {
        const n = parseFloat(e.target.value);
        const stored = Number.isFinite(n) ? normalize?.(n) : undefined;
        setDraft(stored !== undefined && stored !== n ? null : e.target.value);
        if (!Number.isFinite(n)) onInvalid?.();
        else if (n !== value) onCommit(n);
      }}
      onBlur={(e) => {
        setDraft(null);
        onBlur?.(e);
      }}
    />
  );
};
