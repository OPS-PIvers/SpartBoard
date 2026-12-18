import { createContext } from 'react';

export const WordBankFillContext = createContext<
  ((choice: string) => void) | null
>(null);
