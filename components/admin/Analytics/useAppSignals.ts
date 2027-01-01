import { useEffect, useState } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { logError } from '@/utils/logError';
import {
  type AppSignalSummary,
  summarizeAppSignals,
} from '@/functions/src/shared/appSignalSummary';
import { centralDay } from './analyticsTheme';

const WINDOW_MS = 29 * 86_400_000;

export type AppSignalState =
  | { status: 'loading' | 'failed' }
  | { status: 'ready'; summary: AppSignalSummary };

export function useAppSignals(): AppSignalState {
  const [state, setState] = useState<AppSignalState>({ status: 'loading' });
  useEffect(() => {
    let live = true;
    const since = centralDay(Date.now() - WINDOW_MS);
    const load = isAuthBypass
      ? import.meta.env.DEV
        ? import('@/components/dev/analyticsSample').then((m) =>
            m.sampleSignalDocs()
          )
        : Promise.resolve([])
      : getDocs(
          query(collection(db, 'app_signal_days'), where('day', '>=', since))
        ).then((snap) => snap.docs.map((d) => d.data()));
    load
      .then((docs) => {
        if (live)
          setState({
            status: 'ready',
            summary: summarizeAppSignals(docs, since),
          });
      })
      .catch((err: unknown) => {
        logError('analytics.appSignals', err);
        if (live) setState({ status: 'failed' });
      });
    return () => {
      live = false;
    };
  }, []);
  return state;
}
