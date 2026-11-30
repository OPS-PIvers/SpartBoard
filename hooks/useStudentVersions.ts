import { useCallback, useEffect, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import type {
  StudentVersionContent,
  StudentVersionRow,
} from '@/utils/supportStaff/contract';

export interface StudentVersionsScope {
  teacherUid: string;
  quizId: string;
  /** Required for support staff; the teacher may leave it out to list every Class. */
  classlinkClassId?: string;
}

export interface StudentVersionSave {
  classlinkClassId: string;
  questionId: string;
  studentSourcedIds: string[];
  content: StudentVersionContent;
}

const listFn = () =>
  httpsCallable<StudentVersionsScope, { versions: StudentVersionRow[] }>(
    functions,
    'listStudentVersionsV1'
  );
const saveFn = () =>
  httpsCallable<
    StudentVersionSave & { teacherUid: string; quizId: string },
    { saved: number }
  >(functions, 'saveStudentVersionV1');
const chooseFn = () =>
  httpsCallable<{ versionId: string }, { chosen: boolean }>(
    functions,
    'chooseStudentVersionV1'
  );
const removeFn = () =>
  httpsCallable<{ versionId: string }, { removed: boolean }>(
    functions,
    'removeStudentVersionV1'
  );

export interface StudentVersionsApi {
  versions: StudentVersionRow[];
  loading: boolean;
  error: string | null;
  save: (input: StudentVersionSave) => Promise<void>;
  remove: (versionId: string) => Promise<void>;
  /** Teacher only: puts an older saved version back in use. */
  choose: (versionId: string) => Promise<void>;
}

/** S16/S17: the Student versions of one quiz the caller may see, with save and remove. Null scope = off. */
export function useStudentVersions(
  scope: StudentVersionsScope | null
): StudentVersionsApi {
  const key = scope
    ? `${scope.teacherUid}|${scope.quizId}|${scope.classlinkClassId ?? ''}`
    : null;
  const [state, setState] = useState<{
    key: string | null;
    versions: StudentVersionRow[];
    error: string | null;
  }>({ key: null, versions: [], error: null });
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!key || !scope) return;
    let cancelled = false;
    listFn()(scope)
      .then((res) => {
        if (!cancelled)
          setState({ key, versions: res.data.versions, error: null });
      })
      .catch((err: unknown) => {
        console.warn('[useStudentVersions] list failed', err);
        if (!cancelled)
          setState({
            key,
            versions: [],
            error: 'Student versions failed to load.',
          });
      });
    return () => {
      cancelled = true;
    };
    // `scope` is captured by `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reload]);

  const save = useCallback(
    async (input: StudentVersionSave) => {
      if (!scope) return;
      await saveFn()({
        ...input,
        teacherUid: scope.teacherUid,
        quizId: scope.quizId,
      });
      setReload((n) => n + 1);
    },
    [scope]
  );
  const remove = useCallback(async (versionId: string) => {
    await removeFn()({ versionId });
    setReload((n) => n + 1);
  }, []);

  const choose = useCallback(async (versionId: string) => {
    await chooseFn()({ versionId });
    setReload((n) => n + 1);
  }, []);

  const current = state.key === key;
  return {
    versions: current ? state.versions : [],
    loading: !!key && !current,
    error: current ? state.error : null,
    save,
    remove,
    choose,
  };
}
