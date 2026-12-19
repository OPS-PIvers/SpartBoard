import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import { guardPlcCallable } from '@/utils/plcViewAsCallable';

export type PlcContentCollection =
  | 'assessments'
  | 'assignment_index'
  | 'assignments'
  | 'docs'
  | 'flashcard_results'
  | 'flashcard_sets'
  | 'question_banks'
  | 'quizzes'
  | 'rubrics'
  | 'video_activities';

export const PLC_SERVER_TIME = Object.freeze({ __plcSentinel: 'serverTime' });
export const PLC_DELETE_FIELD = Object.freeze({ __plcSentinel: 'deleteField' });

export type PlcContentWrite =
  | {
      op: 'set' | 'update';
      coll: PlcContentCollection;
      id: string;
      data: object;
    }
  | { op: 'delete'; coll: PlcContentCollection; id: string };

interface PlcContentWriteRequest {
  plcId: string;
  writes: PlcContentWrite[];
}

const MAX_WRITES = 100;

const MESSAGES: Record<string, string> = {
  'permission-denied': 'Missing or insufficient permissions.',
  'not-found': 'No document to update.',
};

function bareCode(err: unknown): string | undefined {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string'
    ? code.replace(/^functions\//, '')
    : undefined;
}

export function stripUndefined(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripUndefined);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) out[k] = stripUndefined(v);
    }
    return out;
  }
  return value;
}

async function send(req: PlcContentWriteRequest): Promise<void> {
  await guardPlcCallable(
    req.writes.map((w) => ({
      op: w.op,
      path: `plcs/${req.plcId}/${w.coll}/${w.id}`,
      ...(w.op === 'delete' ? {} : { data: w.data }),
    })),
    () => call(req)
  );
}

async function call(req: PlcContentWriteRequest): Promise<void> {
  const fn = httpsCallable<PlcContentWriteRequest, { written: number }>(
    functions,
    'plcContentWriteV1'
  );
  try {
    await fn(stripUndefined(req) as PlcContentWriteRequest);
  } catch (err) {
    const code = bareCode(err);
    const known = code ? MESSAGES[code] : undefined;
    throw Object.assign(
      new Error(known ?? (err instanceof Error ? err.message : String(err))),
      { code, cause: err }
    );
  }
}

export async function writePlcContent(
  plcId: string,
  writes: PlcContentWrite[]
): Promise<void> {
  for (let i = 0; i < writes.length; i += MAX_WRITES) {
    await send({ plcId, writes: writes.slice(i, i + MAX_WRITES) });
  }
}

export function setPlcContentDoc(
  plcId: string,
  coll: PlcContentCollection,
  id: string,
  data: object
): Promise<void> {
  return writePlcContent(plcId, [{ op: 'set', coll, id, data }]);
}

export function updatePlcContentDoc(
  plcId: string,
  coll: PlcContentCollection,
  id: string,
  data: object
): Promise<void> {
  return writePlcContent(plcId, [{ op: 'update', coll, id, data }]);
}

export function deletePlcContentDoc(
  plcId: string,
  coll: PlcContentCollection,
  id: string
): Promise<void> {
  return writePlcContent(plcId, [{ op: 'delete', coll, id }]);
}
