import { createContext, use } from 'react';
import {
  useActiveBoardLinkedShareHostUid,
  useActiveBoardLinkedShareId,
} from '@/context/dashboardCanvasStore';

export const BoardLinkedShareContext = createContext<string | null | undefined>(
  undefined
);

export function useBoardLinkedShareId(): string | null {
  const own = use(BoardLinkedShareContext);
  const active = useActiveBoardLinkedShareId();
  return own === undefined ? active : own;
}

export const BoardLinkedShareHostContext = createContext<
  string | null | undefined
>(undefined);

export function useBoardLinkedShareHostUid(): string | null {
  const own = use(BoardLinkedShareHostContext);
  const active = useActiveBoardLinkedShareHostUid();
  return own === undefined ? active : own;
}
