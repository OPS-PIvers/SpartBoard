export type StudentKpiCategory =
  'monthlyStudents' | 'weeklyStudents' | 'dailyStudents';

export interface ActiveStudentRow {
  name: string;
  // Teachers whose assignments the student opened (latest open) or who imported their class.
  teachers: { name: string; lastOpenedMs: number }[];
  lastSignInMs: number;
}

export interface ActiveStudentsResponse {
  asOf: number;
  partial: boolean;
  students: ActiveStudentRow[];
}

const DAY_MS = 24 * 60 * 60 * 1000;

export interface StudentListRow {
  name: string;
  teachers: string[];
  lastSignInMs: number;
}

const WINDOW_MS: Partial<Record<StudentKpiCategory, number>> = {
  weeklyStudents: 7 * DAY_MS,
  dailyStudents: DAY_MS,
};

/** Rows for one KPI: the weekly and daily lists keep sign-ins and assignment opens inside their window. */
export function studentsForCategory(
  rows: readonly ActiveStudentRow[],
  category: StudentKpiCategory,
  asOf: number
): StudentListRow[] {
  const windowMs = WINDOW_MS[category];
  const inWindow = (ms: number) =>
    windowMs === undefined || asOf - ms <= windowMs;
  return rows
    .filter((r) => inWindow(r.lastSignInMs))
    .map((r) => ({
      name: r.name,
      lastSignInMs: r.lastSignInMs,
      teachers: r.teachers
        .filter((t) => inWindow(t.lastOpenedMs))
        .map((t) => t.name),
    }));
}
