// Two sample classes the Playground's assignment views share, with the names the student-name lookup answers.

import { answerCallables } from '@/components/playground/workingWidget/networkGuard';

export interface MockStudent {
  uid: string;
  givenName: string;
  familyName: string;
}

const student = (
  uid: string,
  givenName: string,
  familyName: string
): MockStudent => ({ uid, givenName, familyName });

export const PERIOD_1 = { id: 'cl-p1', name: 'Period 1' };
export const PERIOD_3 = { id: 'cl-p3', name: 'Period 3' };

export const PERIOD_1_STUDENTS: MockStudent[] = [
  student('stu-01', 'Ava', 'Martinez'),
  student('stu-02', 'Liam', 'Johnson'),
  student('stu-03', 'Noah', 'Nguyen'),
  student('stu-04', 'Sofia', 'Hernandez-Whitaker'),
  student('stu-05', 'Elijah', 'Brooks'),
  student('stu-06', 'Priya', 'Raman'),
  student('stu-07', 'Mateo', 'Alvarez'),
  student('stu-08', 'Hana', 'Kim'),
  student('stu-09', 'Jordan', 'Okafor'),
  student('stu-10', 'Isabella', 'Rossi'),
  student('stu-11', 'Lucas', 'Andersen'),
  student('stu-12', 'Zoe', 'Fischer'),
  student('stu-13', 'Amir', 'Haddad'),
  student('stu-14', 'Grace', 'Lindqvist'),
];

export const PERIOD_3_STUDENTS: MockStudent[] = [
  student('stu-21', 'Mia', 'Thompson'),
  student('stu-22', 'Ethan', 'Park'),
  student('stu-23', 'Chloe', 'Dubois'),
  student('stu-24', 'Owen', 'Schmidt'),
  student('stu-25', 'Leah', 'Goldberg'),
  student('stu-26', 'Daniel', 'Mensah'),
  student('stu-27', 'Aaliyah', 'Washington'),
  student('stu-28', 'Henry', 'Yamamoto'),
  student('stu-29', 'Emma', 'Novak'),
  student('stu-30', 'Caleb', 'Ortiz'),
];

const BY_CLASS: Record<string, MockStudent[]> = {
  [PERIOD_1.id]: PERIOD_1_STUDENTS,
  [PERIOD_3.id]: PERIOD_3_STUDENTS,
};

/** Every sample student, both classes. */
export const ALL_STUDENTS = [...PERIOD_1_STUDENTS, ...PERIOD_3_STUDENTS];

/** "First Last" as the views show a student. */
export const fullName = (s: MockStudent): string =>
  `${s.givenName} ${s.familyName}`;

// The real lookup returns the targeted class's roster; a call without a sample class gets nothing.
answerCallables((name, data) => {
  if (name !== 'getPseudonymsForAssignmentV1') return undefined;
  const classId = (data as { classId?: unknown } | null)?.classId;
  const students =
    typeof classId === 'string' ? (BY_CLASS[classId] ?? []) : ALL_STUDENTS;
  return {
    pseudonyms: Object.fromEntries(
      students.map((s) => [
        s.uid,
        {
          studentUid: s.uid,
          assignmentPseudonym: s.uid,
          givenName: s.givenName,
          familyName: s.familyName,
        },
      ])
    ),
  };
});
