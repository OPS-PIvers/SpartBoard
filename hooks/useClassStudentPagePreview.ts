import { useEffect, useState } from 'react';
import {
  collection,
  getDocs,
  query,
  where,
  type DocumentData,
} from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import {
  KIND_CONFIG,
  SESSION_KINDS,
  buildAssignmentSummary,
  channelForHydratedData,
  isViewOnlySession,
  type AssignmentSummary,
  type KindConfig,
  type SessionKind,
} from '@/hooks/useStudentAssignments';
import {
  qualifyClassId,
  rawClassId,
} from '@/functions/src/shared/districtClassId';
import { rawClassIdSet } from '@/utils/districtClassMatch';

export type ClassPreviewStatus = 'loading' | 'ready' | 'error';

const statusAllowed = (
  filter: KindConfig['activeFilter'],
  status: unknown
): boolean => {
  if (filter === null) return false;
  if (typeof status !== 'string') return false;
  return 'valueIn' in filter
    ? filter.valueIn.includes(status)
    : status === filter.value;
};

export function studentPageListsSession(
  kind: SessionKind,
  data: DocumentData
): boolean {
  const config = KIND_CONFIG[kind];
  if (isViewOnlySession(kind, data)) return false;
  if (config.activeFilter === null) return true;
  const status = (data as Record<string, unknown>).status;
  return (
    statusAllowed(config.activeFilter, status) ||
    statusAllowed(config.endedFilter, status)
  );
}

export function previewClassIds(
  classId: string,
  orgId: string | null | undefined
): string[] {
  return [...new Set([classId, qualifyClassId(orgId, classId)])];
}

export function classPreviewAssignments(
  docs: ReadonlyArray<{ kind: SessionKind; id: string; data: DocumentData }>,
  classId: string,
  orgId?: string | null
): AssignmentSummary[] {
  const classIds = new Set(previewClassIds(classId, orgId));
  const byKey = new Map<string, AssignmentSummary>();
  const endedByKind = new Map<SessionKind, AssignmentSummary[]>();
  for (const { kind, id, data } of docs) {
    if (!studentPageListsSession(kind, data)) continue;
    const config = KIND_CONFIG[kind];
    const stored = buildAssignmentSummary(
      kind,
      channelForHydratedData(config, data),
      config,
      id,
      data,
      classIds
    );
    const row = {
      ...stored,
      classIds: [...rawClassIdSet(stored.classIds, orgId)],
    };
    if (
      row.individualTargeting ||
      !row.classIds.includes(rawClassId(classId, orgId))
    )
      continue;
    if (row.channel === 'ended') {
      if (KIND_CONFIG[kind].endedOrderBy && row.endedAt === undefined) continue;
      const list = endedByKind.get(kind) ?? [];
      list.push(row);
      endedByKind.set(kind, list);
      continue;
    }
    byKey.set(row.compositeId, row);
  }
  for (const [kind, rows] of endedByKind) {
    rows
      .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))
      .slice(0, KIND_CONFIG[kind].endedLimit)
      .forEach((row) => byKey.set(row.compositeId, row));
  }
  return Array.from(byKey.values()).sort((a, b) => {
    const at = a.endedAt ?? a.createdAt ?? 0;
    const bt = b.endedAt ?? b.createdAt ?? 0;
    if (at !== bt) return bt - at;
    return a.title.localeCompare(b.title);
  });
}

async function readKind(
  kind: SessionKind,
  teacherUid: string,
  classIds: readonly string[]
): Promise<{ kind: SessionKind; id: string; data: DocumentData }[]> {
  const config = KIND_CONFIG[kind];
  const col = collection(db, config.collectionName);
  const single = classIds.length === 1 ? classIds[0] : null;
  const shapes = [
    query(
      col,
      where('teacherUid', '==', teacherUid),
      single !== null
        ? where('classIds', 'array-contains', single)
        : where('classIds', 'array-contains-any', [...classIds])
    ),
  ];
  if (config.dualQuery) {
    shapes.push(
      query(
        col,
        where('teacherUid', '==', teacherUid),
        single !== null
          ? where('classId', '==', single)
          : where('classId', 'in', [...classIds])
      )
    );
  }
  const snaps = await Promise.all(shapes.map((q) => getDocs(q)));
  const seen = new Map<string, DocumentData>();
  for (const snap of snaps) {
    for (const d of snap.docs) seen.set(d.id, d.data());
  }
  return Array.from(seen, ([id, data]) => ({ kind, id, data }));
}

export function useClassStudentPagePreview(
  teacherUid: string | null | undefined,
  classId: string,
  writingEnabled = true,
  orgId: string | null = null
): { status: ClassPreviewStatus; assignments: AssignmentSummary[] } {
  const [result, setResult] = useState<{
    key: string;
    status: 'ready' | 'error';
    assignments: AssignmentSummary[];
  } | null>(null);
  const key = `${teacherUid ?? ''}|${classId}|${writingEnabled ? 'w' : ''}|${orgId ?? ''}`;

  useEffect(() => {
    if (isAuthBypass || !teacherUid || !classId) return;
    let cancelled = false;
    void Promise.allSettled(
      SESSION_KINDS.filter((k) => writingEnabled || k !== 'writing').map((k) =>
        readKind(k, teacherUid, previewClassIds(classId, orgId))
      )
    ).then((perKind) => {
      if (cancelled) return;
      const failed = perKind.filter((r) => r.status === 'rejected');
      failed.forEach((r) =>
        console.error('[useClassStudentPagePreview] read failed', r.reason)
      );
      setResult({
        key,
        status: failed.length > 0 ? 'error' : 'ready',
        assignments: classPreviewAssignments(
          perKind.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])),
          classId,
          orgId
        ),
      });
    });
    return () => {
      cancelled = true;
    };
  }, [key, teacherUid, classId, writingEnabled, orgId]);

  if (isAuthBypass || !teacherUid) return { status: 'ready', assignments: [] };
  if (!result || result.key !== key)
    return { status: 'loading', assignments: [] };
  return { status: result.status, assignments: result.assignments };
}
