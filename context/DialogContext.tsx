import React, { useCallback, useRef, useState } from 'react';
import {
  DialogContext,
  DialogState,
  AlertOptions,
  ConfirmOptions,
  PromptOptions,
} from './DialogContextValue';

let dialogIdCounter = 0;
const nextDialogId = () => `dialog-${++dialogIdCounter}`;

export const DialogProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [currentDialog, setCurrentDialog] = useState<DialogState | null>(null);
  const queue = useRef<DialogState[]>([]);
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
