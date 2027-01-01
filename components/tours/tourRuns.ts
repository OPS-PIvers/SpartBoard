import {
  collection,
  doc,
  getDocs,
  query,
  setDoc,
  where,
  type QuerySnapshot,
} from 'firebase/firestore';
import { db, isConfigured } from '@/config/firebase';
import { logError } from '@/utils/logError';
import { GL_TOURS_COLLECTION } from './tourSnapshot';
import {
  parseTourRun,
  startTourRunLog as startLog,
  TOUR_RUN_WRITE_INTERVAL_MS,
  type TourRun,
  type TourRunLog,
} from './tourRunLog';

export * from './tourRunLog';

const runsRef = (setId: string) =>
  collection(db, GL_TOURS_COLLECTION, setId, 'runs');

const runsIn = (setId: string, snap: QuerySnapshot): TourRun[] =>
  snap.docs.flatMap((d) => {
    const run = parseTourRun(d.data(), setId);
    return run ? [run] : [];
  });

export async function loadTourRuns(setId: string): Promise<TourRun[]> {
  if (!isConfigured) return [];
  return runsIn(setId, await getDocs(runsRef(setId)));
}

export async function loadAdminTourRuns(setId: string): Promise<TourRun[]> {
  if (!isConfigured) return [];
  return runsIn(
    setId,
    await getDocs(query(runsRef(setId), where('admin', '==', true)))
  );
}

export const writeTourRun = (setId: string, uid: string, run: TourRun) =>
  isConfigured ? setDoc(doc(runsRef(setId), uid), run) : Promise.resolve();

export const startTourRunLog = (
  setId: string,
  uid: string,
  start: Parameters<typeof startLog>[2],
  write: (run: TourRun) => Promise<void> = (run) =>
    writeTourRun(setId, uid, run),
  intervalMs = TOUR_RUN_WRITE_INTERVAL_MS
): TourRunLog =>
  startLog(setId, uid, start, write, intervalMs, (err) =>
    logError('tourRuns.write', err, { setId })
  );
