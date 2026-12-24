import { useCallback, useEffect, useMemo, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { auth, functions } from '@/config/firebase';
import { logError } from '@/utils/logError';
import type { StudentTargetRef } from '@/types';
import { studentTargetRefKey } from '@/utils/studentTargetRef';

export interface StudentName {
  givenName: string;
  familyName: string;
}

export interface AssignmentPseudonymMaps {
  byStudentUid: Map<string, StudentName>;
  byAssignmentPseudonym: Map<string, StudentName>;
  targetRefKeyByStudentUid: Map<string, string>;
  targetRefKeyByAssignmentPseudonym: Map<string, string>;
  studentUidByAssignmentPseudonym?: Map<string, string>;
  formerStudentUids?: ReadonlySet<string>;
  classIdByStudentUid?: ReadonlyMap<string, string>;
}

export interface AssignmentPseudonymsResult extends AssignmentPseudonymMaps {
  loading: boolean;
  error: Error | null;
  retry: () => void;
}

interface CallableResponse {
  pseudonyms?: Record<
    string,
    {
      studentUid?: string;
      assignmentPseudonym?: string;
      givenName?: string;
      familyName?: string;
      targetRefKey?: string;
    }
  >;
  formerPseudonyms?: Record<
    string,
    {
      studentUid?: string;
      assignmentPseudonym?: string;
      givenName?: string;
      familyName?: string;
    }
  >;
}

const EMPTY_MAPS: AssignmentPseudonymMaps = {
  byStudentUid: new Map(),
  byAssignmentPseudonym: new Map(),
  targetRefKeyByStudentUid: new Map(),
  targetRefKeyByAssignmentPseudonym: new Map(),
};

const EMPTY_REFS_KEY = '[]';

const NON_CLASSLINK_CLASS_ID_PREFIXES = ['schoology:', 'classroom:'];

function isRosterResolvableClassId(classId: unknown): classId is string {
  return (
    typeof classId === 'string' &&
    classId.length > 0 &&
    !NON_CLASSLINK_CLASS_ID_PREFIXES.some((p) => classId.startsWith(p))
  );
}

let cacheOwnerUid: string | null = null;
let cache: Map<string, Promise<AssignmentPseudonymMaps>> = new Map();

function cacheKey(
  assignmentId: string,
  classId: string,
  orgId: string
): string {
  return `${assignmentId}::${classId}::${orgId}`;
}

function fetchPseudonymMaps(
  assignmentId: string,
  classId: string,
  orgId: string,
  teacherUid: string,
  targetStudents?: readonly StudentTargetRef[]
): Promise<AssignmentPseudonymMaps> {
  if (cacheOwnerUid !== teacherUid) {
    cache = new Map();
    cacheOwnerUid = teacherUid;
  }
  const refsKey = (targetStudents ?? []).map(studentTargetRefKey).join(',');
  const key = `${cacheKey(assignmentId, classId, orgId)}::${refsKey}`;
  const cached = cache.get(key);
  if (cached) return cached;

  const callable = httpsCallable<
    {
      assignmentId: string;
      classId?: string;
      orgId?: string;
      targetStudents?: readonly StudentTargetRef[];
    },
    CallableResponse
  >(functions, 'getPseudonymsForAssignmentV1');

  const payload: {
    assignmentId: string;
    classId?: string;
    orgId?: string;
    targetStudents?: readonly StudentTargetRef[];
  } = { assignmentId };
  if (classId) payload.classId = classId;
  if (orgId) payload.orgId = orgId;
  if (refsKey) payload.targetStudents = targetStudents;

  const promise = callable(payload).then((res) => {
    const entries = res.data?.pseudonyms ?? {};
    const byStudentUid = new Map<string, StudentName>();
    const byAssignmentPseudonym = new Map<string, StudentName>();
    const targetRefKeyByStudentUid = new Map<string, string>();
    const targetRefKeyByAssignmentPseudonym = new Map<string, string>();
    const studentUidByAssignmentPseudonym = new Map<string, string>();
    for (const v of Object.values(entries)) {
      if (v.studentUid && v.assignmentPseudonym)
        studentUidByAssignmentPseudonym.set(
          v.assignmentPseudonym,
          v.studentUid
        );
      const name: StudentName = {
        givenName: v.givenName ?? '',
        familyName: v.familyName ?? '',
      };
      if (v.studentUid) byStudentUid.set(v.studentUid, name);
      if (v.assignmentPseudonym)
        byAssignmentPseudonym.set(v.assignmentPseudonym, name);
      if (v.studentUid && v.targetRefKey)
        targetRefKeyByStudentUid.set(v.studentUid, v.targetRefKey);
      if (v.assignmentPseudonym && v.targetRefKey)
        targetRefKeyByAssignmentPseudonym.set(
          v.assignmentPseudonym,
          v.targetRefKey
        );
    }
    const formerStudentUids = new Set<string>();
    for (const v of Object.values(res.data?.formerPseudonyms ?? {})) {
      const name: StudentName = {
        givenName: v.givenName ?? '',
        familyName: v.familyName ?? '',
      };
      if (v.studentUid && !byStudentUid.has(v.studentUid)) {
        byStudentUid.set(v.studentUid, name);
        formerStudentUids.add(v.studentUid);
      }
      if (
        v.assignmentPseudonym &&
        !byAssignmentPseudonym.has(v.assignmentPseudonym)
      )
        byAssignmentPseudonym.set(v.assignmentPseudonym, name);
    }
    return {
      byStudentUid,
      byAssignmentPseudonym,
      targetRefKeyByStudentUid,
      targetRefKeyByAssignmentPseudonym,
      studentUidByAssignmentPseudonym,
      formerStudentUids,
    };
  });

  cache.set(key, promise);
  promise.catch(() => {
    if (cache.get(key) === promise) cache.delete(key);
  });

  return promise;
}

function toError(reason: unknown): Error {
  return reason instanceof Error ? reason : new Error(String(reason));
}

export async function fetchAssignmentStudentNames(
  assignmentId: string,
  classIds: readonly string[],
  orgId: string | null | undefined,
  teacherUid: string
): Promise<Map<string, StudentName>> {
  const out = new Map<string, StudentName>();
  if (!teacherUid) return out;
  const results = await Promise.allSettled(
    classIds
      .filter(isRosterResolvableClassId)
      .map((id) =>
        fetchPseudonymMaps(assignmentId, id, orgId ?? '', teacherUid)
      )
  );
  for (const r of results)
    if (r.status === 'fulfilled')
      for (const [uid, name] of r.value.byStudentUid)
        if (!out.has(uid)) out.set(uid, name);
  return out;
}

export function formatStudentName(name: StudentName | undefined): string {
  if (!name) return '';
  const full = `${name.givenName} ${name.familyName}`.trim();
  return full;
}

export function useAssignmentPseudonymsMulti(
  assignmentId: string | null | undefined,
  classIds: readonly string[] | null | undefined,
  orgId: string | null | undefined,
  targetStudents?: readonly StudentTargetRef[] | null
): AssignmentPseudonymsResult {
  const classIdsKey = useMemo(
    () =>
      (classIds ?? [])
        .filter(isRosterResolvableClassId)
        .slice()
        .sort()
        .join('|'),
    [classIds]
  );
  const orgKey = orgId ?? '';
  const refsKey = useMemo(
    () =>
      JSON.stringify(
        (targetStudents ?? [])
          .map(studentTargetRefKey)
          .sort((a, b) => a.localeCompare(b))
      ),
    [targetStudents]
  );
  const [resolved, setResolved] = useState<{
    key: string;
    maps: AssignmentPseudonymMaps;
    error: Error | null;
  }>({ key: '', maps: EMPTY_MAPS, error: null });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    if (!assignmentId) return;
    if (classIdsKey.length === 0 && refsKey === EMPTY_REFS_KEY) return;
    const teacherUid = auth.currentUser?.uid ?? '';
    if (!teacherUid) return;
    const refsInEffect = [...(targetStudents ?? [])].sort((a, b) =>
      studentTargetRefKey(a).localeCompare(studentTargetRefKey(b))
    );
    const cleanedInEffect =
      refsInEffect.length > 0
        ? ['']
        : classIdsKey
          ? classIdsKey.split('|')
          : [];
    let cancelled = false;
    const key = `${assignmentId}::${classIdsKey}::${orgKey}::${refsKey}::${attempt}`;
    Promise.allSettled(
      cleanedInEffect.map((cid) =>
        fetchPseudonymMaps(
          assignmentId,
          cid,
          orgKey,
          teacherUid,
          refsInEffect.length > 0 ? refsInEffect : undefined
        )
      )
    )
      .then((results) => {
        if (cancelled) return;
        const byStudentUid = new Map<string, StudentName>();
        const byAssignmentPseudonym = new Map<string, StudentName>();
        const targetRefKeyByStudentUid = new Map<string, string>();
        const targetRefKeyByAssignmentPseudonym = new Map<string, string>();
        const studentUidByAssignmentPseudonym = new Map<string, string>();
        const formerStudentUids = new Set<string>();
        const classIdByStudentUid = new Map<string, string>();
        let error: Error | null = null;
        results.forEach((res, i) => {
          if (res.status === 'fulfilled') {
            const former = res.value.formerStudentUids;
            for (const [k, v] of res.value.byStudentUid) {
              if (former?.has(k)) {
                if (!byStudentUid.has(k)) formerStudentUids.add(k);
                byStudentUid.set(k, byStudentUid.get(k) ?? v);
              } else {
                formerStudentUids.delete(k);
                byStudentUid.set(k, v);
                if (cleanedInEffect[i] && !classIdByStudentUid.has(k))
                  classIdByStudentUid.set(k, cleanedInEffect[i]);
              }
            }
            for (const [k, v] of res.value.byAssignmentPseudonym)
              byAssignmentPseudonym.set(k, v);
            for (const [k, v] of res.value.targetRefKeyByStudentUid)
              targetRefKeyByStudentUid.set(k, v);
            for (const [k, v] of res.value.targetRefKeyByAssignmentPseudonym)
              targetRefKeyByAssignmentPseudonym.set(k, v);
            for (const [k, v] of res.value.studentUidByAssignmentPseudonym ??
              [])
              studentUidByAssignmentPseudonym.set(k, v);
          } else {
            error ??= toError(res.reason);
            logError('useAssignmentPseudonymsMulti.fetchPerClass', res.reason, {
              assignmentId,
              classId: cleanedInEffect[i],
            });
          }
        });
        setResolved({
          key,
          maps: {
            byStudentUid,
            byAssignmentPseudonym,
            targetRefKeyByStudentUid,
            targetRefKeyByAssignmentPseudonym,
            studentUidByAssignmentPseudonym,
            formerStudentUids,
            classIdByStudentUid,
          },
          error,
        });
      })
      .catch((err) => {
        if (cancelled) return;
        logError('useAssignmentPseudonymsMulti.processResults', err, {
          assignmentId,
          classIdsKey,
        });
        setResolved({ key, maps: EMPTY_MAPS, error: toError(err) });
      });
    return () => {
      cancelled = true;
    };
    // `targetStudents` is intentionally excluded below: `refsKey` is its
    // content-derived identity and is what should retrigger the effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assignmentId, classIdsKey, orgKey, refsKey, attempt]);

  const currentKey =
    assignmentId && (classIdsKey.length > 0 || refsKey !== EMPTY_REFS_KEY)
      ? `${assignmentId}::${classIdsKey}::${orgKey}::${refsKey}::${attempt}`
      : '';
  const isCurrent = currentKey !== '' && resolved.key === currentKey;
  const loading = currentKey !== '' && !isCurrent && !!auth.currentUser?.uid;
  const maps = isCurrent ? resolved.maps : EMPTY_MAPS;
  const error = isCurrent ? resolved.error : null;
  return useMemo(
    () => ({ ...maps, loading, error, retry }),
    [maps, loading, error, retry]
  );
}
