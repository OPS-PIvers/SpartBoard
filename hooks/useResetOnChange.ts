import { useState } from 'react';

export function useResetOnChange<T>(
  value: T,
  onChange: (next: T, prev: T) => void
): void {
  const [prev, setPrev] = useState(value);
  if (!Object.is(value, prev)) {
    setPrev(value);
    onChange(value, prev);
  }
}
