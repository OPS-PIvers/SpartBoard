import { useEffect, useEffectEvent, useRef } from 'react';

/** Runs one AI Conversion per mount; StrictMode's second run is ignored and a closed flow drops the result. */
export function useAiConversionRun<T>(
  run: () => Promise<T>,
  onResult: (result: T) => void,
  onError: (message: string) => void
): void {
  const started = useRef(false);
  const alive = useRef(false);
  const start = useEffectEvent((isCancelled: () => boolean): void => {
    if (started.current) return;
    started.current = true;
    run().then(
      (result) => {
        if (!isCancelled()) onResult(result);
      },
      (err: unknown) => {
        if (isCancelled()) return;
        onError(
          err instanceof Error && err.message
            ? err.message
            : 'The AI could not convert this. Try again.'
        );
      }
    );
  });
  // The AI call is the external system; the flow remounts per pick, so it runs once.
  useEffect(() => {
    alive.current = true;
    start(() => !alive.current);
    return () => {
      alive.current = false;
    };
  }, []);
}
