export const LAST_ACTIVITY_KEY = 'spart_last_activity';

export const hasStoredTeacherSession = (): boolean => {
  try {
    return localStorage.getItem(LAST_ACTIVITY_KEY) !== null;
  } catch {
    return false;
  }
};
