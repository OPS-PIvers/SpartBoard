import { useCallback, useContext, useEffect, useState } from 'react';
import { collection, onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions, isAuthBypass } from '@/config/firebase';
import { AuthContext } from '@/context/AuthContextValue';
import { logError } from '@/utils/logError';
import {
  COURSES_SUBCOLLECTION,
  type Course,
  type SaveCourseReply,
  type SaveCourseRequest,
} from '@/functions/src/shared/course';

export interface UseCoursesResult {
  courses: Course[];
  loading: boolean;
  error: string | null;
  saveCourse: (request: SaveCourseRequest) => Promise<SaveCourseReply>;
}

const callSaveCourse = (request: SaveCourseRequest) =>
  httpsCallable<SaveCourseRequest, SaveCourseReply>(
    functions,
    'saveCourseV1'
  )(request);

export function useCourses(enabled = true): UseCoursesResult {
  const uid = useContext(AuthContext)?.user?.uid ?? null;
  const live = enabled && !!uid && !isAuthBypass;
  const [state, setState] = useState<{
    key: string | null;
    courses: Course[];
    error: string | null;
  }>({ key: null, courses: [], error: null });
  const key = live ? uid : null;

  useEffect(() => {
    if (!key) return;
    return onSnapshot(
      collection(db, 'users', key, COURSES_SUBCOLLECTION),
      (snap) => {
        const courses = snap.docs
          .map((d) => ({ ...(d.data() as Omit<Course, 'id'>), id: d.id }))
          .sort((a, b) => a.name.localeCompare(b.name));
        setState({ key, courses, error: null });
      },
      (err) => {
        logError('useCourses', err);
        setState({ key, courses: [], error: err.message });
      }
    );
  }, [key]);

  const saveCourse = useCallback(
    async (request: SaveCourseRequest) => (await callSaveCourse(request)).data,
    []
  );

  const current = state.key === key && key !== null;
  return {
    courses: current ? state.courses : [],
    loading: live && !current,
    error: current ? state.error : null,
    saveCourse,
  };
}
