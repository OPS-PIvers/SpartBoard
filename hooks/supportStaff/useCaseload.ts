import { useCallback, useEffect, useState } from 'react';
import { logError } from '@/utils/logError';
import type {
  CaseloadClass,
  CaseloadSource,
  CaseloadWorkInput,
  CaseloadWorkResult,
} from '@/utils/supportStaff/caseload';

export type Loadable<T> =
  { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: T };

/** The caller's Classes and attached students, loaded once per open. */
export function useCaseload(source: CaseloadSource, enabled: boolean) {
  const [state, setState] = useState<Loadable<CaseloadClass[]>>({
    status: 'loading',
  });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    source.loadCaseload().then(
      (data) => live && setState({ status: 'ready', data }),
      (err: unknown) => {
        logError('caseload.load', err);
        if (live) setState({ status: 'error' });
      }
    );
    return () => {
      live = false;
    };
  }, [source, enabled, attempt]);
  const reload = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }, []);
  return { state, reload };
}

/** Live progress is polled from the callable; support staff never open the teacher's live data. */
export const CASELOAD_POLL_MS = 15_000;

/** One piece of work for the caller's students; marks it seen on open, then polls while the tab is visible. */
export function useCaseloadWork(
  source: CaseloadSource,
  input: CaseloadWorkInput
) {
  const { teacherUid, rosterId, kind, sessionId } = input;
  const [state, setState] = useState<Loadable<CaseloadWorkResult>>({
    status: 'loading',
  });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const key = { teacherUid, rosterId, kind, sessionId };
    // Questions are read once; later polls keep the copy already held.
    let held: CaseloadWorkResult['questions'] = null;
    // Once answers show, one read of the questions is enough, even when it found none.
    let asked = false;
    const apply = (data: CaseloadWorkResult) => {
      if (data.questions) held = data.questions;
      if (data.answersShown) asked = true;
      setState({
        status: 'ready',
        data: data.answersShown ? { ...data, questions: held } : data,
      });
    };
    const poll = () => {
      timer = setTimeout(() => {
        if (document.visibilityState !== 'visible') return poll();
        source
          .loadWork({ ...key, skipQuestions: held !== null || asked }, false)
          .then(
            (data) => {
              if (!live) return;
              apply(data);
              poll();
            },
            (err: unknown) => {
              logError('caseload.poll', err);
              if (!live) return;
              // A removed grant won't come back on its own, so stop polling.
              if (
                (err as { code?: string } | null)?.code?.endsWith(
                  'permission-denied'
                )
              )
                setState({ status: 'error' });
              else poll();
            }
          );
      }, CASELOAD_POLL_MS);
    };
    source.loadWork(key, true).then(
      (data) => {
        if (!live) return;
        apply(data);
        poll();
      },
      (err: unknown) => {
        logError('caseload.work', err);
        if (live) setState({ status: 'error' });
      }
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [source, teacherUid, rosterId, kind, sessionId, attempt]);
  const reload = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((n) => n + 1);
  }, []);
  return { state, reload };
}
