import { createContext } from 'react';
import type { SubShareContentKind, SubstituteShareRoster } from '@/types';

export interface SubShareContentValue {
  shareId: string;
  version: number;
  boardId: string | null;
  rosters: SubstituteShareRoster[];
  load: (kind: SubShareContentKind, itemId: string) => Promise<unknown>;
  loadKey: (
    kind: SubShareContentKind,
    itemId: string
  ) => Promise<{ payload: unknown; denied: boolean }>;
}

export const SubShareContentContext =
  createContext<SubShareContentValue | null>(null);
