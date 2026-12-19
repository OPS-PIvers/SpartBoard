import { createContext, useContext } from 'react';

export interface SubShareHostValue {
  teacherName: string | null;
}

export const SubShareHostContext = createContext<SubShareHostValue | null>(
  null
);

export function useSubShareHost(): SubShareHostValue | null {
  return useContext(SubShareHostContext);
}
