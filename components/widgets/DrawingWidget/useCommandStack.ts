import { useCallback, useMemo, useRef, useState } from 'react';
import { DrawableObject } from '@/types';
import { DrawingCommand, applyCommand } from './commands';

interface UseCommandStackOptions {
  pageKey: string;
  objects: readonly DrawableObject[];
  onObjectsChange: (next: DrawableObject[]) => void;
}

interface UseCommandStackResult {
  push: (cmd: DrawingCommand) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  clear: () => void;
  forgetPage: (pageKey: string) => void;
}

interface PerPageStack {
  past: DrawingCommand[];
  future: DrawingCommand[];
}

const EMPTY_STACK: PerPageStack = { past: [], future: [] };

export const MAX_UNDO_DEPTH = 100;

const appendPast = (past: DrawingCommand[], cmd: DrawingCommand) =>
  [...past, cmd].slice(-MAX_UNDO_DEPTH);

export const useCommandStack = ({
  pageKey,
  objects,
  onObjectsChange,
}: UseCommandStackOptions): UseCommandStackResult => {
  const [stacks, setStacks] = useState<Record<string, PerPageStack>>({});

  const objectsRef = useRef<readonly DrawableObject[]>(objects);
  // eslint-disable-next-line react-hooks/refs
  objectsRef.current = objects;
  const stacksRef = useRef<Record<string, PerPageStack>>(stacks);
  // eslint-disable-next-line react-hooks/refs
  stacksRef.current = stacks;

  const active = stacks[pageKey] ?? EMPTY_STACK;

  const push = useCallback(
    (cmd: DrawingCommand) => {
      const next = applyCommand(objectsRef.current, cmd, 'forward');
      const curStack = stacksRef.current[pageKey] ?? EMPTY_STACK;
      const nextStacks: Record<string, PerPageStack> = {
        ...stacksRef.current,
        [pageKey]: {
          past: appendPast(curStack.past, cmd),
          future: [],
        },
      };
      stacksRef.current = nextStacks;
      setStacks(nextStacks);
      objectsRef.current = next;
      onObjectsChange(next);
    },
    [pageKey, onObjectsChange]
  );

  const undo = useCallback(() => {
    const curStack = stacksRef.current[pageKey] ?? EMPTY_STACK;
    if (curStack.past.length === 0) return;
    const cmd = curStack.past[curStack.past.length - 1];
    const next = applyCommand(objectsRef.current, cmd, 'reverse');
    const nextStacks: Record<string, PerPageStack> = {
      ...stacksRef.current,
      [pageKey]: {
        past: curStack.past.slice(0, -1),
        future: [...curStack.future, cmd],
      },
    };
    stacksRef.current = nextStacks;
    setStacks(nextStacks);
    objectsRef.current = next;
    onObjectsChange(next);
  }, [pageKey, onObjectsChange]);

  const redo = useCallback(() => {
    const curStack = stacksRef.current[pageKey] ?? EMPTY_STACK;
    if (curStack.future.length === 0) return;
    const cmd = curStack.future[curStack.future.length - 1];
    const next = applyCommand(objectsRef.current, cmd, 'forward');
    const nextStacks: Record<string, PerPageStack> = {
      ...stacksRef.current,
      [pageKey]: {
        past: appendPast(curStack.past, cmd),
        future: curStack.future.slice(0, -1),
      },
    };
    stacksRef.current = nextStacks;
    setStacks(nextStacks);
    objectsRef.current = next;
    onObjectsChange(next);
  }, [pageKey, onObjectsChange]);

  const clear = useCallback(() => {
    setStacks((prev) => {
      if (!prev[pageKey]) return prev;
      const next = { ...prev };
      next[pageKey] = EMPTY_STACK;
      return next;
    });
  }, [pageKey]);

  const forgetPage = useCallback((key: string) => {
    setStacks((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  return useMemo(
    () => ({
      push,
      undo,
      redo,
      canUndo: active.past.length > 0,
      canRedo: active.future.length > 0,
      clear,
      forgetPage,
    }),
    [
      push,
      undo,
      redo,
      active.past.length,
      active.future.length,
      clear,
      forgetPage,
    ]
  );
};
