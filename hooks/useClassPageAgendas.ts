import { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { db, isAuthBypass } from '@/config/firebase';
import { logError } from '@/utils/logError';
import {
  CLASS_PAGES_COLLECTION,
  CLASS_PAGE_TEACHERS_SUBCOLLECTION,
  cleanCourseAgenda,
  cleanCourseText,
  cleanPinnedLinks,
  COURSE_MAX_NAME_LENGTH,
  type CourseAgenda,
  type CoursePinnedLink,
} from '@/functions/src/shared/course';
import { readStored, writeStored } from '@/utils/safeStorage';

export interface ClassPageCopyRow {
  teacherUid: string;
  teacherName: string;
  agenda: CourseAgenda | null;
  pinnedLinks: CoursePinnedLink[];
}

export interface ClassPageAgenda extends CourseAgenda {
  teacherName: string | null;
}

export interface ClassPageView {
  agendas: ClassPageAgenda[];
  links: CoursePinnedLink[];
}

export function readClassPageCopy(
  teacherUid: string,
  data: Record<string, unknown> | undefined
): ClassPageCopyRow | null {
  if (!data) return null;
  return {
    teacherUid,
    teacherName: cleanCourseText(data.teacherName, COURSE_MAX_NAME_LENGTH),
    agenda: cleanCourseAgenda(data.agenda),
    pinnedLinks: cleanPinnedLinks(data.pinnedLinks),
  };
}

export function classPageView(
  copies: readonly ClassPageCopyRow[]
): ClassPageView {
  const sorted = [...copies].sort(
    (a, b) =>
      a.teacherName.localeCompare(b.teacherName) ||
      a.teacherUid.localeCompare(b.teacherUid)
  );
  const decks = new Map<string, ClassPageCopyRow>();
  for (const copy of sorted) {
    if (copy.agenda && !decks.has(copy.agenda.fileId))
      decks.set(copy.agenda.fileId, copy);
  }
  const several = decks.size > 1;
  const agendas = [...decks.values()].map((copy) => ({
    fileId: copy.agenda?.fileId ?? '',
    title: copy.agenda?.title ?? '',
    ...(copy.agenda?.aspect !== undefined
      ? { aspect: copy.agenda.aspect }
      : {}),
    teacherName: several ? copy.teacherName || null : null,
  }));
  const seen = new Set<string>();
  const links: CoursePinnedLink[] = [];
  for (const copy of sorted) {
    for (const link of copy.pinnedLinks) {
      if (seen.has(link.url)) continue;
      seen.add(link.url);
      links.push(link);
    }
  }
  return { agendas, links };
}

const EMPTY: ClassPageView = { agendas: [], links: [] };
const CLASS_PAGE_WAIT_MS = 1500;

const seenKey = (classId: string) => `spartboard.classPageSeen.${classId}`;

const rememberClassPage = (classId: string, copies: ClassPageCopyRow[]) => {
  const { agendas, links } = classPageView(copies);
  writeStored(seenKey(classId), agendas.length || links.length ? '1' : '0');
};

export function useClassPageAgendas(
  classId: string | null,
  teacherUid?: string | null,
  orgId?: string | null
): ClassPageView & { loading: boolean } {
  const districtFilter = orgId && orgId !== 'orono' ? orgId : '';
  const key =
    classId && !isAuthBypass && teacherUid !== null
      ? `${classId}\u0000${teacherUid ?? ''}\u0000${districtFilter}`
      : null;
  const [state, setState] = useState<{
    key: string | null;
    copies: ClassPageCopyRow[];
  }>({ key: null, copies: [] });

  useEffect(() => {
    if (!key || !classId) return;
    const onError = (err: Error) => {
      logError('useClassPageAgendas', err, { classId });
      setState({ key, copies: [] });
    };
    const teachers = collection(
      db,
      CLASS_PAGES_COLLECTION,
      classId,
      CLASS_PAGE_TEACHERS_SUBCOLLECTION
    );
    if (teacherUid) {
      return onSnapshot(
        doc(teachers, teacherUid),
        (snap) => {
          const copy = readClassPageCopy(snap.id, snap.data());
          setState({ key, copies: copy ? [copy] : [] });
        },
        onError
      );
    }
    return onSnapshot(
      districtFilter
        ? query(teachers, where('orgId', '==', districtFilter))
        : teachers,
      (snap) => {
        const copies = snap.docs
          .map((d) => readClassPageCopy(d.id, d.data()))
          .filter((c): c is ClassPageCopyRow => c !== null);
        rememberClassPage(classId, copies);
        setState({ key, copies });
      },
      onError
    );
  }, [key, classId, teacherUid, districtFilter]);

  const [waitedKey, setWaitedKey] = useState<string | null>(null);
  useEffect(() => {
    if (!key) return;
    const id = window.setTimeout(() => setWaitedKey(key), CLASS_PAGE_WAIT_MS);
    return () => window.clearTimeout(id);
  }, [key]);

  const copies = state.key === key ? state.copies : null;
  const expected = classId !== null && readStored(seenKey(classId)) === '1';
  const loading =
    key !== null && copies === null && waitedKey !== key && expected;
  return useMemo(
    () => ({ ...(copies ? classPageView(copies) : EMPTY), loading }),
    [copies, loading]
  );
}
