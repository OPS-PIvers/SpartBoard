/**
 * useAssignmentPseudonymsMulti — teacher-side name resolution for ClassLink
 * students.
 *
 * Calls `getPseudonymsForAssignmentV1` once per (assignmentId, classId) pair
 * and returns two reverse maps so grading viewers can render student names
 * regardless of which pseudonym their response docs are keyed by:
 *
 *   - `byStudentUid`           — keyed by HMAC(sourcedId). Matches Firestore
 *                                docs that use `auth.currentUser.uid` as the
 *                                doc ID (quiz, video-activity, guided-
 *                                learning responses).
 *   - `byAssignmentPseudonym`  — keyed by HMAC(studentUid + assignmentId).
 *                                Matches Firestore docs that use a per-
 *                                assignment opaque id as the doc ID (mini-
 *                                app submissions).
 *
 * The callable is only invoked when a classId is non-empty (i.e. the
 * assignment was targeted to a ClassLink class). Unmatched ids in the
 * reverse maps mean the submitting student arrived via the legacy code+PIN
 * flow — callers should fall back to their existing PIN / anonymous label.
 *
 * Module-level Promise-valued cache so sibling viewers (e.g. AssignmentsModal
 * opening a row-level modal) de-dupe the round trip. Cache is invalidated
 * when the authenticated teacher uid changes.
 */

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
  /**
   * `studentUid` -> namespaced `StudentTargetRef` key (`classlink:{sourcedId}`
   * / `test:{emailLower}`, see `utils/studentTargetRef.ts`). Lets grading
   * viewers (C4) resolve a response's `overridesBySourcedId` entry on the
   * teacher's assignment doc without ever seeing the raw sourcedId/email.
   */
  targetRefKeyByStudentUid: Map<string, string>;
  /**
   * `assignmentPseudonym` -> namespaced `StudentTargetRef` key. Mini-app
   * submissions are keyed by `assignmentPseudonym`, not `studentUid` (see
   * module doc above) — D2's roster builder uses this map (rather than
   * `targetRefKeyByStudentUid`) to join a mini-app submission doc back to a
   * roster student / override for that response-keying scheme.
   */
  targetRefKeyByAssignmentPseudonym: Map<string, string>;
  /** `assignmentPseudonym` -> the student's sign-in uid, for per-student session marks (Pause, Let in now). */
  studentUidByAssignmentPseudonym?: Map<string, string>;
  /** Students who have left the class: named in the maps above, but not part of today's class list. */
  formerStudentUids?: ReadonlySet<string>;
}

/** The maps plus fetch state; hold name-dependent output while `loading`. */
export interface AssignmentPseudonymsResult extends AssignmentPseudonymMaps {
  /** True while a lookup for the current inputs is in flight. */
  loading: boolean;
  /** Set when any per-class lookup failed; the maps hold whatever resolved. */
  error: Error | null;
  /** Re-runs the lookup (failed lookups are already evicted from the cache). */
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
  /** Students who left the class; names only, never class members. */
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

/** `refsKey` value when `targetStudents` is empty — used for the empty-check guard. */
const EMPTY_REFS_KEY = '[]';

// LMS section ids (`schoology:`/`classroom:`) aren't ClassLink classes; the callable always rejects them.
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
  // orgId is part of the key so a teacher who belongs to multiple orgs
  // doesn't get a cached test-class result from the wrong org. For ClassLink
  // classes (no test-class doc under any org) the lookup result is identical
  // regardless of orgId, so the duplicate cache cost is negligible.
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

/** One-shot names for an assignment's classes; a class that fails is skipped. */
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

/**
 * Resolve pseudonym maps for a session targeted to one or more ClassLink
 * classes. Pass a single-element array for single-class sessions; pass the
 * session's `classIds` array for multi-class. Fetches the pseudonym map per
 * classId and merges results into a single pair of reverse maps. A student
 * enrolled in multiple selected classes resolves to the same name from
 * either.
 *
 * Per-class fetches run under `Promise.allSettled` so one failing classId
 * (403, transient CF error) does not zero out the whole map — partial
 * resolution is strictly better than zero. Failed classIds are reported
 * via `logError`.
 */
export function useAssignmentPseudonymsMulti(
  assignmentId: string | null | undefined,
  classIds: readonly string[] | null | undefined,
  orgId: string | null | undefined,
  /**
   * M17 D2: for `targetMode:'students'` assignments, the assignment doc's
   * `targetStudents` refs. Present ⇒ one ref-scoped call replaces the per-class
   * fan-out, so partial rosters resolve exactly the targeted students. Absent
   * ⇒ today's per-classId behavior, unchanged.
   */
  targetStudents?: readonly StudentTargetRef[] | null
): AssignmentPseudonymsResult {
  // `classIdsKey` is the canonical, value-stable identity for the caller's
  // class list. Deriving it as a memo lets the effect depend on just
  // `[assignmentId, classIdsKey, orgKey]` without re-running for unchanged
  // identity. The effect itself re-derives the cleaned list from the key.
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
  // Value-stable identity for the ref list's content, same rationale as
  // `classIdsKey`. Used ONLY as an effect-dependency trigger — never parsed
  // back into refs (a sourcedId/email containing '|' would mis-split a
  // joined key). The effect reads the actual refs from the `targetStudents`
  // prop directly (closed over at effect-run time), not from this key.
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
    // `Promise.allSettled` (not `Promise.all`) so a single classId's lookup
    // failing — 403 from a revoked share, transient CF unavailability, etc.
    // — must not zero out the entire map. Partial resolution is strictly
    // better than zero; downstream consumers fall back to PIN / 'Student'
    // for unresolved uids.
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
        let error: Error | null = null;
        results.forEach((res, i) => {
          if (res.status === 'fulfilled') {
            const former = res.value.formerStudentUids;
            for (const [k, v] of res.value.byStudentUid) {
              // A student enrolled in any of the classes is a current member.
              if (former?.has(k)) {
                if (!byStudentUid.has(k)) formerStudentUids.add(k);
                byStudentUid.set(k, byStudentUid.get(k) ?? v);
              } else {
                formerStudentUids.delete(k);
                byStudentUid.set(k, v);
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
          },
          error,
        });
      })
      .catch((err) => {
        // `allSettled` itself can't reject, but the `.then` handler body
        // can throw (non-iterable shape drift in `byStudentUid`, an error
        // inside `logError`, a `setResolved` race during unmount). Without
        // this `.catch`, that becomes a global `unhandledrejection` and
        // the viewer is stuck on empty maps forever with no signal.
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
  // Without a signed-in teacher the effect never fetches, so never report loading.
  const loading = currentKey !== '' && !isCurrent && !!auth.currentUser?.uid;
  const maps = isCurrent ? resolved.maps : EMPTY_MAPS;
  const error = isCurrent ? resolved.error : null;
  return useMemo(
    () => ({ ...maps, loading, error, retry }),
    [maps, loading, error, retry]
  );
}
