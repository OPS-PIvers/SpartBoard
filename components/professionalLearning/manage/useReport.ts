import { useEffect, useState } from 'react';
import { logError } from '@/utils/logError';

/** A bar's width for n out of total. */
export const share = (n: number, total: number) =>
  total > 0 ? `${(n / total) * 100}%` : '0%';

/** Loads a report once per id; a failed load shows one plain error. */
export function useReport<T>(
  load: (id: string) => Promise<T>,
  id: string,
  logName: string
): { report: T | null; error: string | null } {
  const [state, setState] = useState<{
    id: string;
    report: T | null;
    error: string | null;
  }>({ id: '', report: null, error: null });
  useEffect(() => {
    let live = true;
    load(id).then(
      (report) => {
        if (live) setState({ id, report, error: null });
      },
      (err: unknown) => {
        logError(logName, err, { id });
        if (live) {
          setState({
            id,
            report: null,
            error: "The report couldn't load. Try again.",
          });
        }
      }
    );
    return () => {
      live = false;
    };
  }, [load, id, logName]);
  return state.id === id
    ? { report: state.report, error: state.error }
    : { report: null, error: null };
}
