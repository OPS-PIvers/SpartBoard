// The Students screen's remembered view: sort, score display and level tags.
export type StudentSort = 'score' | 'lastName';
export type ScoreDisplay = 'percent' | 'points';
export interface StudentView {
  sort: StudentSort;
  display: ScoreDisplay;
  /** Show each student's "Level 1" / "Level 2" tag; off by default. */
  levels: boolean;
}

const STUDENT_VIEW_KEY = 'spartboard.quizResults.studentView';

export const readStudentView = (uid: string | undefined): StudentView => {
  try {
    const raw = localStorage.getItem(`${STUDENT_VIEW_KEY}.${uid ?? 'anon'}`);
    const [sort, display, levels] = (raw ?? '').split('|');
    return {
      sort: sort === 'lastName' ? 'lastName' : 'score',
      display: display === 'points' ? 'points' : 'percent',
      levels: levels === 'levels',
    };
  } catch {
    return { sort: 'score', display: 'percent', levels: false };
  }
};

export const writeStudentView = (
  uid: string | undefined,
  view: StudentView
): void => {
  try {
    localStorage.setItem(
      `${STUDENT_VIEW_KEY}.${uid ?? 'anon'}`,
      `${view.sort}|${view.display}${view.levels ? '|levels' : ''}`
    );
  } catch {
    // Storage blocked: the choice still holds for this visit.
  }
};
