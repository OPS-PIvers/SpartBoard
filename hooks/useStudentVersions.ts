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

/** The callables behind the hook; the dev harness swaps in fixtures. */
export interface StudentVersionCalls {
  list: (scope: StudentVersionsScope) => Promise<StudentVersionRow[]>;
  save: (
    input: StudentVersionSave & { teacherUid: string; quizId: string }
  ) => Promise<void>;
  choose: (versionId: string) => Promise<void>;
  remove: (versionId: string) => Promise<void>;
}

// Created on call, not at import: tests that mock firebase/functions import this module.
export const callableStudentVersionCalls: StudentVersionCalls = {
  list: async (scope) =>
    (
      await httpsCallable<
        StudentVersionsScope,
        { versions: StudentVersionRow[] }
      >(
        functions,
        'listStudentVersionsV1'
      )(scope)
    ).data.versions,
  save: async (input) => {
    await httpsCallable(functions, 'saveStudentVersionV1')(input);
  },
  choose: async (versionId) => {
    await httpsCallable(functions, 'chooseStudentVersionV1')({ versionId });
  },
  remove: async (versionId) => {
    await httpsCallable(functions, 'removeStudentVersionV1')({ versionId });
  },
};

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
  scope: StudentVersionsScope | null,
  calls: StudentVersionCalls = callableStudentVersionCalls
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
    calls
      .list(scope)
      .then((versions) => {
        if (!cancelled) setState({ key, versions, error: null });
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
  }, [key, reload, calls]);

  const save = useCallback(
    async (input: StudentVersionSave) => {
      if (!scope) return;
      await calls.save({
        ...input,
        teacherUid: scope.teacherUid,
        quizId: scope.quizId,
      });
      setReload((n) => n + 1);
    },
    [scope, calls]
  );
  const remove = useCallback(
    async (versionId: string) => {
      await calls.remove(versionId);
      setReload((n) => n + 1);
    },
    [calls]
  );

  const choose = useCallback(
    async (versionId: string) => {
      await calls.choose(versionId);
      setReload((n) => n + 1);
    },
    [calls]
  );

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
