import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useBlockReload } from '@/utils/reloadBlockers';

export type AutosaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error';

interface UseAutosaveOptions {
  draftToken: unknown;
  resetKey?: unknown;
  enabled: boolean;
  delayMs?: number;
  onSave: () => void | Promise<void>;
}

export interface AutosaveController {
  status: AutosaveStatus;
  error: Error | null;
  flush: (options?: { force?: boolean }) => Promise<boolean>;
  hasUnsavedWork: boolean;
}

const DEFAULT_DELAY_MS = 1200;

const sameDraft = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length)
    return false;
  return a.every((value, i) => Object.is(value, b[i]));
};

export const useAutosave = ({
  draftToken,
  resetKey,
  enabled,
  delayMs = DEFAULT_DELAY_MS,
  onSave,
}: UseAutosaveOptions): AutosaveController => {
  const [status, setStatus] = useState<AutosaveStatus>('idle');
  const [error, setError] = useState<Error | null>(null);
  const [cycle, setCycle] = useState(0);

  const [savedToken, setSavedToken] = useState<unknown>(draftToken);
  const savedTokenRef = useRef<unknown>(draftToken);
  const [prevResetKey, setPrevResetKey] = useState(resetKey);

  const onSaveRef = useRef(onSave);
  const inFlightRef = useRef<Promise<void> | null>(null);
  const enabledRef = useRef(enabled);
  const draftTokenRef = useRef(draftToken);
  const lastWriteOkRef = useRef(true);
  const settledStatusRef = useRef<AutosaveStatus>('idle');
  const statusRef = useRef(status);
  useLayoutEffect(() => {
    statusRef.current = status;
    onSaveRef.current = onSave;
    enabledRef.current = enabled;
    draftTokenRef.current = draftToken;
  });

  if (!Object.is(resetKey, prevResetKey)) {
    setPrevResetKey(resetKey);
    setSavedToken(draftToken);
    // eslint-disable-next-line react-hooks/refs -- reset alongside state when the record changes
    savedTokenRef.current = draftToken;
    setStatus('idle');
    setError(null);
    // eslint-disable-next-line react-hooks/refs -- reset alongside state when the record changes
    lastWriteOkRef.current = true;
    // eslint-disable-next-line react-hooks/refs -- reset alongside state when the record changes
    settledStatusRef.current = 'idle';
  }

  const runSave = useCallback(async (): Promise<void> => {
    if (inFlightRef.current) return inFlightRef.current;
    savedTokenRef.current = draftTokenRef.current;
    setSavedToken(draftTokenRef.current);
    setStatus('saving');
    const run = (async () => {
      try {
        await onSaveRef.current();
        lastWriteOkRef.current = true;
        settledStatusRef.current = 'saved';
        setError(null);
        setStatus('saved');
      } catch (err) {
        console.error('Autosave failed.', err);
        lastWriteOkRef.current = false;
        settledStatusRef.current = 'error';
        setError(err instanceof Error ? err : new Error(String(err)));
        setStatus('error');
      } finally {
        inFlightRef.current = null;
        setCycle((c) => c + 1);
      }
    })();
    inFlightRef.current = run;
    return run;
  }, []);

  const outstanding = !sameDraft(draftToken, savedToken);

  useEffect(() => {
    if (!enabled || !outstanding) {
      setStatus((current) =>
        current === 'pending' ? settledStatusRef.current : current
      );
      return undefined;
    }
    if (statusRef.current !== 'pending' && statusRef.current !== 'saving') {
      setStatus((current) => (current === 'saving' ? current : 'pending'));
    }
    const timer = window.setTimeout(() => void runSave(), delayMs);
    return () => window.clearTimeout(timer);
    // `draftToken` restarts the quiet period on every edit; `cycle` re-checks
    // once a write settles, in case the draft moved on while it was running.
  }, [enabled, outstanding, draftToken, delayMs, cycle, runSave]);

  const flush = useCallback(
    async (options?: { force?: boolean }): Promise<boolean> => {
      if (inFlightRef.current) await inFlightRef.current;
      if (!enabledRef.current && !options?.force) return true;
      const unsaved = !sameDraft(draftTokenRef.current, savedTokenRef.current);
      if (!unsaved && lastWriteOkRef.current) return true;
      await runSave();
      return lastWriteOkRef.current;
    },
    [runSave]
  );

  useEffect(
    () => () => {
      const owed = () =>
        enabledRef.current &&
        !sameDraft(draftTokenRef.current, savedTokenRef.current);
      const save = () => {
        if (!owed()) return;
        void Promise.resolve()
          .then(() => onSaveRef.current())
          .catch((err: unknown) => console.error('Autosave failed.', err));
      };
      if (inFlightRef.current) void inFlightRef.current.then(save);
      else save();
    },
    []
  );

  const hasUnsavedWork = status === 'error' || outstanding;
  useBlockReload(hasUnsavedWork, 'unsaved-edits');

  useEffect(() => {
    if (!hasUnsavedWork) return undefined;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasUnsavedWork]);

  return { status, error, flush, hasUnsavedWork };
};
