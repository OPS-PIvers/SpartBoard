import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  parseDistrictReport,
  parseModuleReport,
  parsePathReport,
  type DistrictReport,
  type ModuleReport,
  type PathReport,
} from '@/config/professionalLearningReports';
import { db, functions } from '@/config/firebase';
import {
  PL_MODULES_COLLECTION,
  type LearningModule,
} from '@/config/professionalLearningModules';
import type { LearningPath } from '@/config/professionalLearningPaths';
import { splitDocs } from './learningModules';
import {
  PL_ASSIGNMENTS_COLLECTION,
  PL_SESSIONS_COLLECTION,
  parseAssignment,
  parsePartSessions,
  parseProgress,
  plProgressPath,
  type LearningAssignment,
  type LearningProgress,
  type PartSession,
  type PartUpload,
} from '@/config/professionalLearningDelivery';
import {
  PL_RECORDS_COLLECTION,
  parseRecord,
  type LearningRecord,
} from '@/config/professionalLearningRecords';

type OnError = (err: unknown) => void;

export function watchPublishedModules(
  onChange: (list: {
    modules: LearningModule[];
    paths: LearningPath[];
  }) => void,
  onError: OnError
): () => void {
  return onSnapshot(
    query(
      collection(db, PL_MODULES_COLLECTION),
      where('status', '==', 'published')
    ),
    (snap) => onChange(splitDocs(snap.docs)),
    onError
  );
}

const parseAll = (docs: { id: string; data: () => unknown }[]) =>
  docs
    .map((d) => parseAssignment(d.id, d.data()))
    .filter((a): a is LearningAssignment => a !== null);

export function watchModuleAssignments(
  module: { id: string; ownerEmail: string },
  onChange: (assignments: LearningAssignment[]) => void,
  onError: OnError
): () => void {
  return onSnapshot(
    query(
      collection(db, PL_ASSIGNMENTS_COLLECTION),
      where('moduleId', '==', module.id),
      where('ownerEmail', '==', module.ownerEmail)
    ),
    (snap) => onChange(parseAll(snap.docs)),
    onError
  );
}

export function watchAssignmentsFor(
  email: string,
  onChange: (assignments: LearningAssignment[]) => void,
  onError: OnError
): () => void {
  const ref = collection(db, PL_ASSIGNMENTS_COLLECTION);
  let open: LearningAssignment[] | null = null;
  let named: LearningAssignment[] | null = null;
  const emit = () => {
    if (open && named) onChange([...open, ...named]);
  };
  const stopOpen = onSnapshot(
    query(ref, where('emails', '==', [])),
    (snap) => {
      open = parseAll(snap.docs);
      emit();
    },
    onError
  );
  const stopNamed = onSnapshot(
    query(ref, where('emails', 'array-contains', email)),
    (snap) => {
      named = parseAll(snap.docs);
      emit();
    },
    onError
  );
  return () => {
    stopOpen();
    stopNamed();
  };
}

export async function addAssignment(
  a: Omit<LearningAssignment, 'id'>
): Promise<void> {
  await addDoc(collection(db, PL_ASSIGNMENTS_COLLECTION), a);
}

export async function removeAssignment(id: string): Promise<void> {
  await deleteDoc(doc(db, PL_ASSIGNMENTS_COLLECTION, id));
}

export function watchMyProgress(
  email: string,
  onChange: (progress: Map<string, LearningProgress>) => void,
  onError: OnError
): () => void {
  return onSnapshot(
    collection(db, plProgressPath(email)),
    (snap) =>
      onChange(
        new Map(snap.docs.map((d) => [d.id, parseProgress(d.id, d.data())]))
      ),
    onError
  );
}

export function watchMyRecords(
  email: string,
  onChange: (records: LearningRecord[]) => void,
  onError: OnError
): () => void {
  return onSnapshot(
    query(collection(db, PL_RECORDS_COLLECTION), where('email', '==', email)),
    (snap) =>
      onChange(
        snap.docs
          .map((d) => parseRecord(d.id, d.data()))
          .filter((r): r is LearningRecord => r !== null)
      ),
    onError
  );
}

export function watchMyMember(
  orgId: string,
  email: string,
  onChange: (m: { positionId: string; buildingIds: string[] }) => void,
  onError: OnError
): () => void {
  return onSnapshot(
    doc(db, 'organizations', orgId, 'members', email),
    (snap) => {
      const d: Record<string, unknown> = snap.data() ?? {};
      onChange({
        positionId: typeof d.positionId === 'string' ? d.positionId : '',
        buildingIds: Array.isArray(d.buildingIds)
          ? d.buildingIds.filter((b): b is string => typeof b === 'string')
          : [],
      });
    },
    onError
  );
}

export async function completePart(
  moduleId: string,
  partId: string,
  reply: {
    text?: string;
    code?: string;
    file?: PartUpload;
    ratings?: Record<string, number>;
  } = {}
): Promise<'in-progress' | 'completed'> {
  const call = httpsCallable<
    {
      moduleId: string;
      partId: string;
      text?: string;
      code?: string;
      file?: PartUpload;
      ratings?: Record<string, number>;
    },
    { state: 'in-progress' | 'completed' }
  >(functions, 'plProgressV1');
  const res = await call({ moduleId, partId, ...reply });
  return res.data.state;
}

export async function freshStartPart(
  moduleId: string,
  partId: string
): Promise<boolean> {
  const call = httpsCallable<
    { moduleId: string; partId: string; fresh: true },
    { reset: boolean }
  >(functions, 'plProgressV1');
  const res = await call({ moduleId, partId, fresh: true });
  return res.data.reset;
}

export async function openModule(
  moduleId: string
): Promise<'in-progress' | 'completed' | null> {
  const call = httpsCallable<
    { moduleId: string; open: true },
    { opened: boolean; state: 'in-progress' | 'completed' | null }
  >(functions, 'plProgressV1');
  const res = await call({ moduleId, open: true });
  return res.data.state;
}

export interface EventCodes {
  checkIn: string;
  checkOut: string;
}

export async function loadEventCodes(
  moduleId: string,
  partId: string,
  fresh = false
): Promise<EventCodes> {
  const call = httpsCallable<
    { moduleId: string; partId: string; fresh: boolean },
    EventCodes
  >(functions, 'plEventCodesV1');
  return (await call({ moduleId, partId, fresh })).data;
}

export async function grantAttempt(
  moduleId: string,
  email: string
): Promise<number> {
  const call = httpsCallable<
    { moduleId: string; email: string },
    { granted: number }
  >(functions, 'plGrantAttemptV1');
  return (await call({ moduleId, email })).data.granted;
}

export async function remindNotFinished(
  moduleId: string
): Promise<{ sent: number; open: number }> {
  const call = httpsCallable<
    { moduleId: string },
    { sent: number; open: number }
  >(functions, 'plRemindNotFinishedV1');
  return (await call({ moduleId })).data;
}

export function watchPartSessions(
  moduleId: string,
  onChange: (sessions: Map<string, PartSession>) => void,
  onError: OnError
): () => void {
  return onSnapshot(
    doc(db, PL_SESSIONS_COLLECTION, moduleId),
    (snap) => onChange(parsePartSessions(snap.data())),
    onError
  );
}

export async function readPartSessions(
  moduleId: string
): Promise<Map<string, PartSession>> {
  const snap = await getDoc(doc(db, PL_SESSIONS_COLLECTION, moduleId));
  return parsePartSessions(snap.data());
}

export async function publishPartSessions(
  moduleId: string,
  content: Record<string, Record<string, unknown>>
): Promise<number> {
  const call = httpsCallable<
    { moduleId: string; content: Record<string, Record<string, unknown>> },
    { created: number }
  >(functions, 'plPublishModuleV1');
  const res = await call({ moduleId, content });
  return res.data.created;
}

export async function loadModuleReport(
  moduleId: string
): Promise<ModuleReport> {
  const call = httpsCallable<{ moduleId: string }, unknown>(
    functions,
    'plModuleReportV1'
  );
  return parseModuleReport((await call({ moduleId })).data);
}

export async function loadPathReport(pathId: string): Promise<PathReport> {
  const call = httpsCallable<{ moduleId: string }, unknown>(
    functions,
    'plPathReportV1'
  );
  return parsePathReport((await call({ moduleId: pathId })).data);
}

export async function loadDistrictReport(
  schoolYear: number
): Promise<DistrictReport> {
  const call = httpsCallable<{ schoolYear: number }, unknown>(
    functions,
    'plDistrictReportV1'
  );
  return parseDistrictReport((await call({ schoolYear })).data);
}
