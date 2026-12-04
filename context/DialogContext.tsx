import React, { useCallback, useRef, useState } from 'react';
import {
  DialogContext,
  DialogState,
  AlertOptions,
  ConfirmOptions,
  PromptOptions,
} from './DialogContextValue';

// ─── Provider ─────────────────────────────────────────────────────────────────

let dialogIdCounter = 0;
// Monotonic id so DialogContainer can force a fresh mount per dialog occurrence.
const nextDialogId = () => `dialog-${++dialogIdCounter}`;

export const DialogProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [currentDialog, setCurrentDialog] = useState<DialogState | null>(null);
  // Queue of pending dialogs. Always push here first; processQueue promotes one at a time.
  const queue = useRef<DialogState[]>([]);
  // Ref flag prevents race: multiple enqueue() calls in the same tick
  // can't all see currentDialog===null and overwrite each other.
  const isShowingRef = useRef(false);

  const processQueue = useCallback(() => {
    if (isShowingRef.current || queue.current.length === 0) return;
    const next = queue.current.shift();
    if (next) {
      isShowingRef.current = true;
      setCurrentDialog(next);
    }
  }, []);

  const openNext = useCallback(() => {
    isShowingRef.current = false;
    setCurrentDialog(null);
    processQueue();
  }, [processQueue]);

  const enqueue = useCallback(
    (dialog: DialogState) => {
      queue.current.push(dialog);
      processQueue();
    },
    [processQueue]
  );

  const showAlert = useCallback(
    (message: string, options: AlertOptions = {}): Promise<void> => {
      return new Promise<void>((resolve) => {
        let settled = false;
        enqueue({
          id: nextDialogId(),
          kind: 'alert',
          message,
          options,
          resolve: () => {
            if (settled) return;
            settled = true;
            resolve();
            openNext();
          },
        });
      });
    },
    [enqueue, openNext]
  );

  const showConfirm = useCallback(
    (message: string, options: ConfirmOptions = {}): Promise<boolean> => {
      return new Promise<boolean>((resolve) => {
        let settled = false;
        enqueue({
          id: nextDialogId(),
          kind: 'confirm',
          message,
          options,
          resolve: (value: boolean) => {
            if (settled) return;
            settled = true;
            resolve(value);
            openNext();
          },
        });
      });
    },
    [enqueue, openNext]
  );

  const showPrompt = useCallback(
    (message: string, options: PromptOptions = {}): Promise<string | null> => {
      return new Promise<string | null>((resolve) => {
        let settled = false;
        enqueue({
          id: nextDialogId(),
          kind: 'prompt',
          message,
          options,
          resolve: (value: string | null) => {
            if (settled) return;
            settled = true;
            resolve(value);
            openNext();
          },
        });
      });
    },
    [enqueue, openNext]
  );

  return (
    <DialogContext.Provider
      value={{ currentDialog, showAlert, showConfirm, showPrompt }}
    >
      {children}
    </DialogContext.Provider>
  );
};
