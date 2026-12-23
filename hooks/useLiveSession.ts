import { useState, useEffect, useCallback, useReducer } from 'react';
import {
  doc,
  onSnapshot,
  updateDoc,
  setDoc,
  collection,
  deleteDoc,
  deleteField,
  getDoc,
  getDocs,
  writeBatch,
} from 'firebase/firestore';
import { db, auth } from '@/config/firebase';
import {
  Dashboard,
  LiveSession,
  LiveStudent,
  WidgetType,
  WidgetConfig,
} from '@/types';
import { hydrateMiniAppConfig } from '@/utils/hydrateMiniAppHtml';
import { sessionDistrictStamp } from '@/utils/sessionDistrict';
import {
  deriveLiveSessionState,
  initialLiveSessionState,
  liveSessionReducer,
  startKind,
  type StudentConnection,
} from '@/utils/liveSessionState';

const SESSIONS_COLLECTION = 'sessions';
const STUDENTS_COLLECTION = 'students';
const CODES_COLLECTION = 'live_session_codes';

const MAX_PIN_LENGTH = 10;

const CODE_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

function randomSessionCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => CODE_ALPHABET[b % 36]).join('');
}

const START_CODE_ATTEMPTS = 3;

async function allocateSessionCode(): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = randomSessionCode();
    const snap = await getDoc(doc(db, CODES_COLLECTION, candidate));
    if (!snap.exists()) return candidate;
  }
  return randomSessionCode();
}

const isPermissionDenied = (err: unknown): boolean =>
  typeof err === 'object' &&
  err !== null &&
  'code' in err &&
  err.code === 'permission-denied';

async function claimOwnCode(teacherUid: string, code: string): Promise<void> {
  const ref = doc(db, CODES_COLLECTION, code);
  const pointer = await getDoc(ref);
  if (pointer.exists()) return;
  await setDoc(ref, { teacherUid, createdAt: Date.now() });
}

export async function endLiveSession(userId: string): Promise<void> {
  const sessionRef = doc(db, SESSIONS_COLLECTION, userId);
  const ended = await getDoc(sessionRef).catch(() => null);
  const endedCode = ended?.exists()
    ? (ended.data() as LiveSession).code
    : undefined;
  const endedOk = await updateDoc(sessionRef, {
    isActive: false,
    activeWidgetId: null,
    activeWidgetType: null,
    activeWidgetConfig: deleteField(),
    frozen: false,
  }).then(
    () => true,
    (err: unknown) => {
      console.error('Failed to end session:', err);
      return false;
    }
  );
  if (endedOk && endedCode) {
    void deleteDoc(doc(db, CODES_COLLECTION, endedCode)).catch(() => undefined);
  }

  const studentsRef = collection(
    db,
    SESSIONS_COLLECTION,
    userId,
    STUDENTS_COLLECTION
  );
  const studentsSnapshot = await getDocs(studentsRef).catch((err) => {
    console.error('Failed to fetch students for disconnection:', err);
    return null;
  });

  if (studentsSnapshot) {
    const disconnectPromises = studentsSnapshot.docs.map((doc) =>
      updateDoc(doc.ref, { status: 'disconnected' }).catch((err) => {
        console.error(`Failed to disconnect student ${doc.id}:`, err);
      })
    );
    await Promise.all(disconnectPromises);
  }
}

const endingForDeletedBoard = new Set<string>();

export async function endLiveSessionForDeletedBoard(
  userId: string,
  deleted: Dashboard,
  remaining: Dashboard[]
): Promise<void> {
  if (deleted.widgets.length === 0) return;
  try {
    const snap = await getDoc(doc(db, SESSIONS_COLLECTION, userId));
    const liveState = deriveLiveSessionState(
      snap.exists() ? (snap.data() as LiveSession) : null
    );
    if (liveState.kind !== 'live') return;
    const holdsLiveWidget = (board: Dashboard) =>
      board.widgets.some((w) => w.id === liveState.widgetId);
    if (!holdsLiveWidget(deleted) || remaining.some(holdsLiveWidget)) return;
    if (endingForDeletedBoard.has(userId)) return;
    endingForDeletedBoard.add(userId);
    await endLiveSession(userId).finally(() =>
      endingForDeletedBoard.delete(userId)
    );
  } catch (err) {
    console.error('Failed to end the live session of a deleted board:', err);
  }
}

export interface UseLiveSessionResult {
  session: LiveSession | null;
  students: LiveStudent[];
  loading: boolean;
  startSession: (
    widgetId: string,
    widgetType: WidgetType,
    config?: WidgetConfig,
    background?: string
  ) => Promise<LiveSession>;
  updateSessionConfig: (config: WidgetConfig) => Promise<void>;
  updateSessionBackground: (background: string) => Promise<void>;
  endSession: () => Promise<void>;
  leaveSession: () => Promise<void>;
  removeStudent: (studentId: string) => Promise<void>;
  toggleFreezeStudent: (
    studentId: string,
    currentStatus: 'active' | 'frozen' | 'disconnected'
  ) => Promise<void>;
  toggleGlobalFreeze: (freeze: boolean) => Promise<void>;
  joinSession: (pin: string, unsanitizedCode: string) => Promise<string>;
  studentId: string | null;
  studentPin: string | null;
  individualFrozen: boolean;
  connection: StudentConnection;
}

export const useLiveSession = (
  userId: string | undefined,
  role: 'teacher' | 'student',
  joinCode?: string,
  canAccess: boolean = true
): UseLiveSessionResult => {
  const [state, dispatch] = useReducer(liveSessionReducer, undefined, () =>
    initialLiveSessionState(role, joinCode)
  );
  const { session, loading, students, connection } = state;
  const studentId = connection.kind === 'joined' ? connection.studentId : null;
  const studentPin = connection.kind === 'joined' ? connection.pin : null;
  const individualFrozen = connection.kind === 'joined' && connection.frozen;
  const [joinSeq, setJoinSeq] = useState(0);

  const [prevDeps, setPrevDeps] = useState({
    role,
    userId,
    joinCode,
    isActive: session?.isActive,
  });

  if (
    role !== prevDeps.role ||
    userId !== prevDeps.userId ||
    joinCode !== prevDeps.joinCode ||
    session?.isActive !== prevDeps.isActive
  ) {
    setPrevDeps({
      role,
      userId,
      joinCode,
      isActive: session?.isActive,
    });

    const targetId = role === 'teacher' ? userId : joinCode;
    const switchedCode =
      role !== 'teacher' &&
      !!prevDeps.joinCode &&
      joinCode !== prevDeps.joinCode;
    if (!targetId || switchedCode) dispatch({ type: 'targetCleared' });

    if (role !== 'teacher' || !userId || !session?.isActive) {
      dispatch({ type: 'rosterCleared' });
    }
  }

  useEffect(() => {
    const targetId = role === 'teacher' ? userId : joinCode;
    if (!targetId) {
      return;
    }

    let isCurrent = true;
    const sessionRef = doc(db, SESSIONS_COLLECTION, targetId);

    const unsubscribeSession = onSnapshot(
      sessionRef,
      (docSnap) => {
        if (!isCurrent) return;
        dispatch({
          type: 'sessionSnapshot',
          session: docSnap.exists() ? (docSnap.data() as LiveSession) : null,
        });
      },
      (err) => {
        if (!isCurrent) return;
        console.error('Session subscription error:', err);
        dispatch({ type: 'sessionError' });
      }
    );

    return () => {
      isCurrent = false;
      unsubscribeSession();
    };
  }, [userId, joinCode, role, joinSeq]);

  useEffect(() => {
    if (role !== 'teacher' || !userId || !session?.isActive) {
      return;
    }

    let isCurrent = true;
    const studentsRef = collection(
      db,
      SESSIONS_COLLECTION,
      userId,
      STUDENTS_COLLECTION
    );
    const unsubscribeStudents = onSnapshot(studentsRef, (snapshot) => {
      if (!isCurrent) return;
      const studentList = snapshot.docs.map((doc) => ({
        ...doc.data(),
        id: doc.id,
      })) as LiveStudent[];

      dispatch({ type: 'rosterSnapshot', students: studentList });
    });

    return () => {
      isCurrent = false;
      unsubscribeStudents();
    };
  }, [userId, role, session?.isActive]);

  const liveCode = role === 'teacher' && session?.isActive ? session.code : '';
  useEffect(() => {
    if (!userId || !liveCode) return;
    claimOwnCode(userId, liveCode).catch((err) => {
      console.error('Failed to claim live session code:', err);
    });
  }, [userId, liveCode]);

  useEffect(() => {
    if (role !== 'student' || !joinCode || !studentId) {
      return;
    }

    let isCurrent = true;
    const myStudentRef = doc(
      db,
      SESSIONS_COLLECTION,
      joinCode,
      STUDENTS_COLLECTION,
      studentId
    );
    const unsubscribeStudent = onSnapshot(myStudentRef, (docSnap) => {
      if (!isCurrent) return;
      dispatch({
        type: 'myRecordSnapshot',
        studentId,
        record: docSnap.exists() ? (docSnap.data() as LiveStudent) : null,
      });
    });

    return () => {
      isCurrent = false;
      unsubscribeStudent();
    };
  }, [joinCode, role, studentId]);

  const joinSession = async (pin: string, unsanitizedCode: string) => {
    const normalizedCode = unsanitizedCode
      .trim()
      .replace(/[^a-zA-Z0-9]/g, '')
      .toUpperCase();

    if (!normalizedCode) {
      throw new Error('Invalid code format');
    }

    const sanitizedPin = pin.trim().substring(0, MAX_PIN_LENGTH);

    if (!sanitizedPin) {
      throw new Error('PIN is required');
    }

    const uid = auth.currentUser?.uid;
    if (!uid) {
      throw new Error('Not authenticated — please wait and try again');
    }

    const pointer = await getDoc(doc(db, CODES_COLLECTION, normalizedCode));
    const teacherId = pointer.exists()
      ? (pointer.data() as { teacherUid?: string }).teacherUid
      : undefined;
    if (!teacherId) {
      throw new Error('Session not found');
    }

    const studentsRef = collection(
      db,
      SESSIONS_COLLECTION,
      teacherId,
      STUDENTS_COLLECTION
    );
    const newStudent: Omit<LiveStudent, 'id'> = {
      pin: sanitizedPin,
      status: 'active',
      joinedAt: Date.now(),
      lastActive: Date.now(),
      code: normalizedCode,
    };

    await setDoc(doc(studentsRef, uid), newStudent).catch((err: unknown) => {
      if (isPermissionDenied(err)) throw new Error('Session not found');
      throw err;
    });
    dispatch({ type: 'joined', studentId: uid, pin: sanitizedPin });
    setJoinSeq((n) => n + 1);
    return teacherId;
  };

  const leaveSession = useCallback(async () => {
    if (role !== 'student' || !joinCode || !studentId) return;
    const studentRef = doc(
      db,
      SESSIONS_COLLECTION,
      joinCode,
      STUDENTS_COLLECTION,
      studentId
    );
    try {
      await updateDoc(studentRef, { status: 'disconnected' });
    } catch (err) {
      console.error('Failed to leave session:', err);
    } finally {
      dispatch({ type: 'left' });
    }
  }, [role, joinCode, studentId]);

  const removeStudent = useCallback(
    async (targetStudentId: string) => {
      if (role !== 'teacher' || !userId) return;
      const studentRef = doc(
        db,
        SESSIONS_COLLECTION,
        userId,
        STUDENTS_COLLECTION,
        targetStudentId
      );
      await deleteDoc(studentRef).catch((err) => {
        console.error(`Failed to remove student ${targetStudentId}:`, err);
      });
    },
    [role, userId]
  );

  const startSession = useCallback(
    async (
      widgetId: string,
      widgetType: WidgetType,
      rawConfig?: WidgetConfig,
      background?: string
    ) => {
      if (!userId) {
        throw new Error('Not authenticated');
      }
      const config = await hydrateMiniAppConfig(rawConfig, userId);

      const sessionRef = doc(db, SESSIONS_COLLECTION, userId);
      const current = await getDoc(sessionRef).catch((err) => {
        console.error('Failed to read current session:', err);
        return null;
      });
      const currentSession = current?.exists()
        ? (current.data() as LiveSession)
        : null;
      if (
        currentSession &&
        startKind(deriveLiveSessionState(currentSession)) === 'switch'
      ) {
        if (currentSession.code) {
          await claimOwnCode(userId, currentSession.code).catch((err) => {
            console.error('Failed to claim live session code:', err);
          });
        }
        await updateDoc(sessionRef, {
          activeWidgetId: widgetId,
          activeWidgetType: widgetType,
          activeWidgetConfig: config ?? deleteField(),
          background: background ?? deleteField(),
          frozen: false,
        }).catch((err) => {
          console.error('Failed to switch live widget:', err);
          throw err;
        });
        const switched: LiveSession = {
          ...currentSession,
          id: userId,
          activeWidgetId: widgetId,
          activeWidgetType: widgetType,
          activeWidgetConfig: config,
          background,
          frozen: false,
        };
        return switched;
      }

      const studentsSnapshot = await getDocs(
        collection(db, SESSIONS_COLLECTION, userId, STUDENTS_COLLECTION)
      );

      const district = await sessionDistrictStamp();
      let newSession: LiveSession | null = null;
      for (let attempt = 0; !newSession; attempt++) {
        const candidate: LiveSession = {
          ...district,
          id: userId,
          isActive: true,
          activeWidgetId: widgetId,
          activeWidgetType: widgetType,
          activeWidgetConfig: config,
          background: background,
          code: await allocateSessionCode(),
          frozen: false,
          createdAt: Date.now(),
        };
        const batch = writeBatch(db);
        batch.set(doc(db, CODES_COLLECTION, candidate.code), {
          teacherUid: userId,
          createdAt: candidate.createdAt,
        });
        batch.set(sessionRef, candidate);
        try {
          await batch.commit();
          newSession = candidate;
        } catch (err) {
          if (isPermissionDenied(err) && attempt < START_CODE_ATTEMPTS - 1) {
            continue;
          }
          console.error('Failed to start session:', err);
          throw err;
        }
      }
      await Promise.all(
        studentsSnapshot.docs.map((d) => deleteDoc(d.ref))
      ).catch((err) => {
        console.error('Failed to clear old students:', err);
      });
      if (currentSession?.code && currentSession.code !== newSession.code) {
        void deleteDoc(doc(db, CODES_COLLECTION, currentSession.code)).catch(
          () => undefined
        );
      }

      return newSession;
    },
    [userId]
  );

  const updateSessionConfig = useCallback(
    async (rawConfig: WidgetConfig) => {
      if (!userId) return;
      const config = await hydrateMiniAppConfig(rawConfig, userId);
      const sessionRef = doc(db, SESSIONS_COLLECTION, userId);
      await updateDoc(sessionRef, { activeWidgetConfig: config }).catch(
        (err) => {
          console.error('Failed to update session config:', err);
        }
      );
    },
    [userId]
  );

  const updateSessionBackground = useCallback(
    async (background: string) => {
      if (!userId) return;
      const sessionRef = doc(db, SESSIONS_COLLECTION, userId);
      await updateDoc(sessionRef, { background }).catch((err) => {
        console.error('Failed to update session background:', err);
      });
    },
    [userId]
  );

  const endSession = useCallback(async () => {
    if (!userId) return;
    await endLiveSession(userId);
  }, [userId]);

  useEffect(() => {
    if (role === 'teacher' && session?.isActive && !canAccess) {
      console.warn(
        '[LiveSession] Feature disabled globally. Ending session...'
      );
      void endSession();
    }
  }, [canAccess, session?.isActive, role, endSession]);

  const toggleFreezeStudent = useCallback(
    async (
      studentId: string,
      currentStatus: 'active' | 'frozen' | 'disconnected'
    ) => {
      if (!userId || currentStatus === 'disconnected') return;
      const studentRef = doc(
        db,
        SESSIONS_COLLECTION,
        userId,
        STUDENTS_COLLECTION,
        studentId
      );
      await updateDoc(studentRef, {
        status: currentStatus === 'active' ? 'frozen' : 'active',
      }).catch((err) => {
        console.error(`Failed to toggle freeze for student ${studentId}:`, err);
      });
    },
    [userId]
  );

  const toggleGlobalFreeze = useCallback(
    async (freeze: boolean) => {
      if (!userId) return;
      const sessionRef = doc(db, SESSIONS_COLLECTION, userId);
      await updateDoc(sessionRef, { frozen: freeze }).catch((err) => {
        console.error('Failed to toggle global freeze:', err);
      });
    },
    [userId]
  );

  return {
    session,
    students,
    loading,
    startSession,
    updateSessionConfig,
    updateSessionBackground,
    endSession,
    leaveSession,
    removeStudent,
    toggleFreezeStudent,
    toggleGlobalFreeze,
    joinSession,
    studentId,
    studentPin,
    individualFrozen,
    connection,
  };
};
