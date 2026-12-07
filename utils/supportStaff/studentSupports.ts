// The teacher's Student supports page (CASELOAD_REDESIGN.md C18 to C21): students in their Classes who have Support staff.
import type { ClassRoster } from '@/types';
import { compareNameText, lastFirstOrUnnamed } from '@/utils/studentName';
import { supportStaffStudentKey } from './api';
import type { SupportNotesSource } from './notes';
import type {
  SupportNotesLatest,
  SupportNotesUnread,
  SupportStaffApproval,
  SupportStaffListEntry,
  SupportStaffLogRow,
  SupportStaffRequestRow,
  SupportStaffRoute,
} from './contract';
import {
  rosterSupportClassId,
  type SaveSharedInput,
  type SetStartHoldInput,
  type StaffSharedSets,
  type TeacherSharedSets,
} from './sharedAccommodations';

export interface SupportedStaff {
  email: string;
  route: SupportStaffRoute;
  approval: SupportStaffApproval;
}

export interface SupportedClass {
  rosterId: string;
  classId: string;
  className: string;
  staff: SupportedStaff[];
}

/** One student on the rail, with their Support staff in each of the teacher's Classes. */
export interface SupportedStudent {
  /** The id grants name the student by. */
  key: string;
  /** "Last, First" from the teacher's own roster. */
  name: string;
  classes: SupportedClass[];
}

/** Where the page gets its data; the dev harness swaps in fixtures. */
export interface StudentSupportsSource {
  loadStaff: (rosterId: string) => Promise<SupportStaffListEntry[]>;
  removeStaff: (input: {
    rosterId: string;
    staffEmail: string;
    studentIds: string[];
  }) => Promise<unknown>;
  loadLog?: (studentKey: string) => Promise<SupportStaffLogRow[]>;
  /** Admin adds waiting on the teacher; absent means the live callables. */
  requests?: {
    list: () => Promise<SupportStaffRequestRow[]>;
    respond: (input: {
      grantIds: string[];
      decision: 'approve' | 'decline';
    }) => Promise<unknown>;
  };
  /** Support notes data; absent means the live callables and the writer's own Drive. */
  notes?: SupportNotesSource;
  notesUnread?: () => Promise<SupportNotesUnread>;
  /** Newest note per student for the table; absent means the live callable. */
  notesLatest?: (studentKeys: string[]) => Promise<SupportNotesLatest>;
  accommodations: {
    /** Every student's sets in the teacher's Classes, for the table. */
    loadAll: () => Promise<TeacherSharedSets>;
    load: (studentKey: string) => Promise<StaffSharedSets>;
    save: (input: SaveSharedInput) => Promise<void>;
    /** C25; absent hides the switch (the run preview is off). */
    setStartHold?: (input: SetStartHoldInput) => Promise<void>;
  };
}

const isTestClass = (r: ClassRoster) =>
  !(r.origin === 'classlink' && r.classlinkClassId) && !!r.testClassId;

/** Rosters a teacher can add Support staff to: ClassLink Classes, and mock classes on dev (S11). */
export const supportableRosters = (rosters: readonly ClassRoster[]) =>
  rosters.filter((r) => rosterSupportClassId(r) !== null && !r.loadError);

/** Each roster's staff list folded so a student appears once, A to Z; declined staff are left out. */
export function buildSupportedStudents(
  rosters: readonly ClassRoster[],
  staffByRoster: ReadonlyMap<string, SupportStaffListEntry[]>
): SupportedStudent[] {
  const byKey = new Map<string, SupportedStudent>();
  for (const roster of rosters) {
    const classId = rosterSupportClassId(roster);
    const entries = staffByRoster.get(roster.id);
    if (!classId || !entries) continue;
    const names = new Map<string, string>();
    for (const s of roster.students) {
      const key = supportStaffStudentKey(s, isTestClass(roster));
      if (key) names.set(key, lastFirstOrUnnamed(s));
    }
    const staffByStudent = new Map<string, SupportedStaff[]>();
    for (const entry of entries) {
      for (const s of entry.students) {
        if (s.approval === 'declined' || !names.has(s.studentSourcedId))
          continue;
        const list = staffByStudent.get(s.studentSourcedId) ?? [];
        list.push({
          email: entry.staffEmail,
          route: s.route,
          approval: s.approval,
        });
        staffByStudent.set(s.studentSourcedId, list);
      }
    }
    for (const [key, staff] of staffByStudent) {
      const student = byKey.get(key) ?? {
        key,
        name: names.get(key) ?? '',
        classes: [],
      };
      student.classes.push({
        rosterId: roster.id,
        classId,
        className: roster.name,
        staff: staff.sort((a, b) => a.email.localeCompare(b.email)),
      });
      byKey.set(key, student);
    }
  }
  return [...byKey.values()].sort((a, b) => compareNameText(a.name, b.name));
}

/** One student's sets out of the teacher's whole view, in the shape the editor reads. */
export function teacherSetsForStudent(
  sets: TeacherSharedSets,
  studentKey: string,
  teacherUid: string
): StaffSharedSets {
  const classes = Object.entries(sets)
    .filter(([, byStudent]) => byStudent[studentKey])
    .map(([classlinkClassId, byStudent]) => ({
      teacherUid,
      classlinkClassId,
      pair: byStudent[studentKey],
    }));
  return {
    wide: classes[0]?.pair.wide ?? null,
    classes: classes.map(({ pair, ...c }) => ({ ...c, cls: pair.cls })),
  };
}
