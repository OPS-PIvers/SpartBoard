import { createContext, useContext, useLayoutEffect } from 'react';
import type { LucideIcon } from 'lucide-react';

export interface AssignedBulkAction {
  id: string;
  label: string;
  icon: LucideIcon;
  destructive?: boolean;
  confirm?: { title: string; message: string; confirmLabel: string };
  run: () => Promise<void | boolean> | void | boolean;
}

export interface AssignedRowSelect {
  selected: boolean;
  toggle: () => void;
}

export const AssignedRowSelectContext = createContext<AssignedRowSelect | null>(
  null
);

export const useAssignedRowSelect = () => useContext(AssignedRowSelectContext);

export type AssignedBulkUndo = (() => Promise<void>) | null;

export interface AssignedBulkOps {
  close?: () => Promise<AssignedBulkUndo>;
  moveToDone?: () => Promise<AssignedBulkUndo>;
}

type Register = (ops: AssignedBulkOps | null) => void;

export const AssignedBulkRegisterContext = createContext<Register | null>(null);

export function useAssignedBulkOps(ops: AssignedBulkOps): void {
  const register = useContext(AssignedBulkRegisterContext);
  useLayoutEffect(() => {
    register?.(ops);
    return () => register?.(null);
  });
}
