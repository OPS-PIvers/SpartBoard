// Activity Wall assignments: one wall for every picked class, or a wall per class.
import {
  collection,
  doc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import type {
  ActivityWallAssignMode,
  ActivityWallAssignment,
  ActivityWallLibraryEntry,
  ActivityWallSession,
  ClassRoster,
} from '@/types';
import {
  activityWallClassSessionId,
  activityWallSessionId,
} from '@/utils/activityWallLinks';
import { mirrorSessionFromEntry } from '@/utils/activityWallNormalize';
import { deriveSessionTargetsFromRosters } from '@/utils/resolveAssignmentTargets';

export const WALL_ASSIGNMENTS = 'activity_wall_assignments';
const WALL_SESSIONS = 'activity_wall_sessions';
const WALL_ENTRIES = 'activity_wall_activities';

export const wallAssignmentsOf = (
  assignments: readonly ActivityWallAssignment[],
  activityId: string
): ActivityWallAssignment[] =>
  assignments.filter((a) => a.activityId === activityId);

/** Per-class assignments of one wall, oldest first, for the widget's class picker. */
export const classWallsOf = (
  assignments: readonly ActivityWallAssignment[],
  activityId: string
): ActivityWallAssignment[] =>
  wallAssignmentsOf(assignments, activityId)
    .filter((a) => a.wallMode === 'per-class')
    .sort((a, b) => a.createdAt - b.createdAt);

/** The session a per-class wall mirrors: the wall's settings, its own class, its own Open or Closed. */
export function classWallSession(
  entry: ActivityWallLibraryEntry,
  uid: string,
  assignment: ActivityWallAssignment
): ActivityWallSession {
  const { classId: _legacy, memberClassIds: _members, ...rest } = entry;
  const session = mirrorSessionFromEntry(
    { ...rest, classIds: assignment.classIds, rosterIds: assignment.rosterIds },
    uid,
    { timelineDates: true }
  );
  return {
    ...session,
    id: assignment.sessionId,
    acceptingResponses: assignment.status === 'active',
  };
}

export interface WallAssignPlan {
  assignments: ActivityWallAssignment[];
  /** The wall itself, retargeted, for a shared wall. */
  entry: ActivityWallLibraryEntry | null;
}

/** The assignment docs, and for a shared wall the retargeted entry, for one Assign. */
export function planWallAssign({
  uid,
  entry,
  mode,
  picked,
  existing,
  now,
  newId = () => crypto.randomUUID(),
}: {
  uid: string;
  entry: ActivityWallLibraryEntry;
  mode: ActivityWallAssignMode;
  picked: readonly ClassRoster[];
  existing: readonly ActivityWallAssignment[];
  now: number;
  newId?: () => string;
}): WallAssignPlan {
  const base = {
    teacherUid: uid,
    activityId: entry.id,
    title: entry.title || 'Untitled wall',
    status: 'active' as const,
    createdAt: now,
  };
  if (mode === 'per-class') {
    return {
      entry: null,
      assignments: picked.map((roster, index) => {
        const id = newId();
        const targets = deriveSessionTargetsFromRosters([roster]);
        return {
          ...base,
          id,
          // Rows made in one Assign keep the class order they were picked in.
          createdAt: now + index,
          wallMode: 'per-class',
          sessionId: activityWallClassSessionId(uid, entry.id, id),
          rosterIds: targets.rosterIds,
          classIds: targets.classIds,
          periodNames: targets.periodNames,
          className: roster.name,
        };
      }),
    };
  }
  const targets = deriveSessionTargetsFromRosters([...picked]);
  // Classes on a shared wall that is still open keep posting to it.
  const stillShared = wallAssignmentsOf(existing, entry.id).filter(
    (a) => a.wallMode === 'shared' && a.status === 'active'
  );
  const classIds = [
    ...new Set([
      ...stillShared.flatMap((a) => a.classIds),
      ...targets.classIds,
    ]),
  ];
  const rosterIds = [
    ...new Set([
      ...stillShared.flatMap((a) => a.rosterIds),
      ...targets.rosterIds,
    ]),
  ];
  const { classId: _legacy, ...rest } = entry;
  return {
    assignments: [
      {
        ...base,
        id: newId(),
        wallMode: 'shared',
        sessionId: activityWallSessionId(uid, entry.id),
        rosterIds: targets.rosterIds,
        classIds: targets.classIds,
        periodNames: targets.periodNames,
        className: targets.periodNames.join(', '),
      },
    ],
    entry: {
      ...rest,
      classIds,
      rosterIds,
      acceptingResponses: true,
      updatedAt: now,
    },
  };
}

const assignmentRef = (uid: string, id: string) =>
  doc(db, 'users', uid, WALL_ASSIGNMENTS, id);

/** Saves one Assign: each per-class wall's session first, so students never land on a missing wall. */
export async function saveWallAssign(
  uid: string,
  entry: ActivityWallLibraryEntry,
  plan: WallAssignPlan,
  saveEntry: (entry: ActivityWallLibraryEntry) => Promise<void>,
  writeMirror: (entry: ActivityWallLibraryEntry) => Promise<void>
): Promise<void> {
  for (const a of plan.assignments) {
    if (a.wallMode !== 'per-class') continue;
    await setDoc(
      doc(db, WALL_SESSIONS, a.sessionId),
      { ...classWallSession(entry, uid, a), updatedAt: Date.now() },
      { merge: true }
    );
  }
  if (plan.entry) {
    await saveEntry(plan.entry);
    await writeMirror(plan.entry);
  }
  const batch = writeBatch(db);
  for (const a of plan.assignments) batch.set(assignmentRef(uid, a.id), a);
  await batch.commit();
}

/** One Assign: the wall with its rules, any per-class walls and the assignment rows. */
export async function assignWall(args: {
  uid: string;
  entry: ActivityWallLibraryEntry;
  mode: ActivityWallAssignMode;
  picked: readonly ClassRoster[];
  existing: readonly ActivityWallAssignment[];
  saveEntry: (entry: ActivityWallLibraryEntry) => Promise<void>;
  writeMirror: (entry: ActivityWallLibraryEntry) => Promise<void>;
}): Promise<WallAssignPlan> {
  const { uid, entry, saveEntry, writeMirror } = args;
  const plan = planWallAssign({
    uid,
    entry,
    mode: args.mode,
    picked: args.picked,
    existing: args.existing,
    now: Date.now(),
  });
  // A wall for each class still keeps the rules on the wall itself.
  if (!plan.entry) {
    await saveEntry(entry);
    await writeMirror(entry);
  }
  await saveWallAssign(uid, entry, plan, saveEntry, writeMirror);
  return plan;
}

/** Adds classes to an open shared wall assignment, as Assign's "Add to assignment" does. */
export async function addClassesToSharedWall(
  uid: string,
  entry: ActivityWallLibraryEntry,
  assignment: ActivityWallAssignment,
  picked: readonly ClassRoster[],
  saveEntry: (entry: ActivityWallLibraryEntry) => Promise<void>,
  writeMirror: (entry: ActivityWallLibraryEntry) => Promise<void>
): Promise<void> {
  const targets = deriveSessionTargetsFromRosters([...picked]);
  const union = (a: readonly string[], b: readonly string[]) => [
    ...new Set([...a, ...b]),
  ];
  const periodNames = union(assignment.periodNames ?? [], targets.periodNames);
  const next: ActivityWallLibraryEntry = {
    ...entry,
    classIds: union(entry.classIds ?? [], targets.classIds),
    rosterIds: union(entry.rosterIds ?? [], targets.rosterIds),
    updatedAt: Date.now(),
  };
  await saveEntry(next);
  await writeMirror(next);
  await updateDoc(assignmentRef(uid, assignment.id), {
    classIds: union(assignment.classIds, targets.classIds),
    rosterIds: union(assignment.rosterIds, targets.rosterIds),
    periodNames,
    className: periodNames.join(', '),
  });
}

/** Every assignment of one wall, read once. */
export async function fetchWallAssignments(
  uid: string,
  activityId: string
): Promise<ActivityWallAssignment[]> {
  const snap = await getDocs(
    query(
      collection(db, 'users', uid, WALL_ASSIGNMENTS),
      where('activityId', '==', activityId)
    )
  );
  return snap.docs.map(
    (d) => ({ ...d.data(), id: d.id }) as ActivityWallAssignment
  );
}

/** Rewrites each per-class wall's session from the wall's settings after an edit. */
export async function mirrorClassWalls(
  uid: string,
  entry: ActivityWallLibraryEntry,
  known?: readonly ActivityWallAssignment[]
): Promise<void> {
  const walls = (known ?? (await fetchWallAssignments(uid, entry.id))).filter(
    (a) => a.activityId === entry.id && a.wallMode === 'per-class'
  );
  await Promise.all(
    walls.map((a) =>
      setDoc(
        doc(db, WALL_SESSIONS, a.sessionId),
        { ...classWallSession(entry, uid, a), updatedAt: Date.now() },
        { merge: true }
      )
    )
  );
}

/** Opens or closes one assignment's wall and keeps the Assigned row in step. */
export async function setWallAssignmentOpen(
  uid: string,
  assignment: ActivityWallAssignment,
  open: boolean
): Promise<void> {
  const batch = writeBatch(db);
  batch.update(assignmentRef(uid, assignment.id), {
    status: open ? 'active' : 'inactive',
  });
  batch.update(doc(db, WALL_SESSIONS, assignment.sessionId), {
    acceptingResponses: open,
  });
  if (assignment.wallMode === 'shared') {
    batch.update(doc(db, 'users', uid, WALL_ENTRIES, assignment.activityId), {
      acceptingResponses: open,
      updatedAt: Date.now(),
    });
  }
  await batch.commit();
}

/** The widget's Open or Closed on a shared wall: its open shared assignments follow. */
export async function syncSharedWallAssignments(
  uid: string,
  activityId: string,
  open: boolean,
  known: readonly ActivityWallAssignment[]
): Promise<void> {
  const shared = wallAssignmentsOf(known, activityId).filter(
    (a) => a.wallMode === 'shared'
  );
  const targets = open
    ? shared
        .filter((a) => a.status === 'inactive')
        .sort((a, b) => b.createdAt - a.createdAt)
        .slice(0, shared.some((a) => a.status === 'active') ? 0 : 1)
    : shared.filter((a) => a.status === 'active');
  if (targets.length === 0) return;
  const batch = writeBatch(db);
  for (const a of targets)
    batch.update(assignmentRef(uid, a.id), {
      status: open ? 'active' : 'inactive',
    });
  await batch.commit();
}

/** Deletes a wall's assignment rows and closes each class's own wall, when the wall itself is deleted. */
export async function deleteWallAssignments(
  uid: string,
  assignments: readonly ActivityWallAssignment[]
): Promise<void> {
  if (assignments.length === 0) return;
  const batch = writeBatch(db);
  for (const a of assignments) {
    batch.delete(assignmentRef(uid, a.id));
    if (a.wallMode === 'per-class')
      batch.set(
        doc(db, WALL_SESSIONS, a.sessionId),
        { acceptingResponses: false, updatedAt: Date.now() },
        { merge: true }
      );
  }
  await batch.commit();
}

/** Where an Activity Wall assignment and its wall live, for the Assigned list's class actions. */
export const WALL_CLASS_COLLECTIONS = {
  sessionCollection: WALL_SESSIONS,
  assignmentCollection: WALL_ASSIGNMENTS,
  refreshIdle: false,
} as const;

/** Close and Reopen on the Assigned list close or open the wall; posts are whole on save. */
export const activityWallLifecycle = (actions: {
  endAssignment: (id: string) => Promise<void>;
  reopenAssignment: (id: string) => Promise<void>;
}) => ({
  end: actions.endAssignment,
  reopen: actions.reopenAssignment,
  isEnded: (a: { status: string }) => a.status === 'inactive',
});
