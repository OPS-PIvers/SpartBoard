export type StudentSort = 'score' | 'lastName';
export type ScoreDisplay = 'percent' | 'points';
export type QuestionSort = 'order' | 'missed';
export interface StudentView {
  sort: StudentSort;
  display: ScoreDisplay;
  levels: boolean;
}

const STUDENT_VIEW_KEY = 'spartboard.quizResults.studentView';
const QUESTION_SORT_KEY = 'spartboard.quizResults.questionSort';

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

export const readQuestionSort = (uid: string | undefined): QuestionSort => {
  try {
    const raw = localStorage.getItem(`${QUESTION_SORT_KEY}.${uid ?? 'anon'}`);
    return raw === 'missed' ? 'missed' : 'order';
  } catch {
    return 'order';
  }
};

export const writeQuestionSort = (
  uid: string | undefined,
  sort: QuestionSort
): void => {
  try {
    localStorage.setItem(`${QUESTION_SORT_KEY}.${uid ?? 'anon'}`, sort);
  } catch {
    return;
  }
};
