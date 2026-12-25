import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';

export interface PromptAudioTakeLedger {
  recorded: (fileId: string) => void;
  keep: (content: unknown) => void;
  seen: (content: unknown) => void;
  release: (content: unknown) => string[];
}

const mentions = (content: unknown): ((id: string) => boolean) => {
  const json = JSON.stringify(content) ?? '';
  return (id) => json.includes(id);
};

export const createPromptAudioTakeLedger = (): PromptAudioTakeLedger => {
  const unsaved = new Set<string>();
  const kept = new Set<string>();
  const committed = new Set<string>();
  return {
    recorded: (fileId) => {
      if (!kept.has(fileId)) unsaved.add(fileId);
    },
    keep: (content) => {
      if (unsaved.size === 0) return;
      const has = mentions(content);
      for (const id of [...unsaved]) {
        if (!has(id)) continue;
        unsaved.delete(id);
        committed.delete(id);
        kept.add(id);
      }
    },
    seen: (content) => {
      const pending = [...unsaved].filter((id) => !committed.has(id));
      if (pending.length === 0) return;
      const has = mentions(content);
      for (const id of pending) if (has(id)) committed.add(id);
    },
    release: (content) => {
      if (committed.size === 0) return [];
      const has = mentions(content);
      const dropped = [...committed].filter((id) => !has(id));
      dropped.forEach((id) => {
        unsaved.delete(id);
        committed.delete(id);
      });
      return dropped;
    },
  };
};

export const PromptAudioTakesContext =
  createContext<PromptAudioTakeLedger | null>(null);

export const usePromptAudioTakes = (): PromptAudioTakeLedger | null =>
  useContext(PromptAudioTakesContext);

export const usePromptAudioTakeCleanup = (draft: unknown) => {
  const { driveService } = useGoogleDrive();
  const [ledger] = useState(createPromptAudioTakeLedger);
  const latest = useRef({ draft, driveService });
  useLayoutEffect(() => {
    latest.current = { draft, driveService };
    ledger.seen(draft);
  });

  const deleteDropped = useCallback(
    (content: unknown) => {
      const drive = latest.current.driveService;
      if (!drive) return;
      for (const id of ledger.release(content)) {
        void drive.trashFile(id).catch(() => undefined);
      }
    },
    [ledger]
  );

  useEffect(
    () => () => deleteDropped({ draft: latest.current.draft }),
    [deleteDropped]
  );

  const saving = useCallback(
    (saved: unknown) => {
      ledger.keep(saved);
      deleteDropped({ saved, draft: latest.current.draft });
    },
    [ledger, deleteDropped]
  );

  return { ledger, saving };
};
