import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { TextField, type TextFieldProps } from '@/components/common/TextField';

const SAVE_DELAY_MS = 500;

/** Saves only what the teacher types, so a name another tab saved is shown and never sent back. */
export const TeamNameInput: React.FC<
  {
    value: string;
    onUpdate: (val: string) => void;
  } & Omit<TextFieldProps, 'value' | 'onChange'>
> = ({ value, onUpdate, onFocus, onBlur, ...rest }) => {
  // Non-null while focused: the typed text wins over incoming saves until blur.
  const [draft, setDraft] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<string | null>(null);
  const onUpdateRef = useRef(onUpdate);
  useLayoutEffect(() => {
    onUpdateRef.current = onUpdate;
  });

  const flush = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    const next = pendingRef.current;
    pendingRef.current = null;
    if (next !== null) onUpdateRef.current(next);
  };
  // No save on unmount: the closure may predate a deleted team or a board switch.
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
  );

  return (
    <TextField
      {...rest}
      variant="inline"
      size="xs"
      value={draft ?? value}
      onFocus={(e) => {
        setDraft(value);
        onFocus?.(e);
      }}
      onChange={(next) => {
        setDraft(next);
        pendingRef.current = next;
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(flush, SAVE_DELAY_MS);
      }}
      onBlur={(e) => {
        flush();
        setDraft(null);
        onBlur?.(e);
      }}
    />
  );
};
