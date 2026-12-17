// Dev-only: runs one Sample data job through the real library, assign and teacher-action code, then unmounts.
import React, {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
} from 'react';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { useQuiz } from '@/hooks/useQuiz';
import { useBankSources } from '@/hooks/useBankSources';
import { useQuizAssignments } from '@/hooks/useQuizAssignments';
import { useSetAssignmentTargets } from '@/hooks/useSetAssignmentTargets';
import { useVideoActivity } from '@/hooks/useVideoActivity';
import { useVideoActivityAssignments } from '@/hooks/useVideoActivityAssignments';
import { useVideoActivitySessionTeacher } from '@/hooks/useVideoActivitySession';
import { assignFromCourse } from '@/hooks/quizAssign/assignFromCourse';
import { useGuidedLearning } from '@/hooks/useGuidedLearning';
import { useGuidedLearningAssignments } from '@/hooks/useGuidedLearningAssignments';
import { useGuidedLearningSessionTeacher } from '@/hooks/useGuidedLearningSession';
import { assignGuidedLearning } from '@/components/widgets/GuidedLearning/guidedLearningAssign';
import { useFlashcardSets } from '@/hooks/useFlashcardSets';
import { useFlashcardAssignments } from '@/hooks/useFlashcardAssignments';
import {
  buildFlashcardAssignSubmission,
  DEFAULT_FLASHCARD_ASSIGN_FORM,
} from '@/components/widgets/Flashcards/utils/flashcardAssign';
import { submitFlashcardAssignment } from '@/components/widgets/Flashcards/utils/flashcardAssignSubmit';
import { useMiniAppSessionTeacher } from '@/hooks/useMiniAppSession';
import { useMiniAppAssignments } from '@/hooks/useMiniAppAssignments';
import { useMiniAppLibrary } from '@/components/widgets/MiniApp/hooks/useMiniAppLibrary';
import { assignMiniApp } from '@/components/widgets/MiniApp/miniAppAssign';
import { DEFAULT_MINI_APP_RESULTS } from '@/utils/miniAppResults';
import {
  deleteDoc,
  doc,
  FieldPath,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { useWritingAssignmentLibrary } from '@/hooks/useWritingAssignmentLibrary';
import { useWritingAssignmentSessions } from '@/hooks/useWritingAssignmentSessions';
import { buildWritingAssignSubmission } from '@/utils/writingAssign';
import { submitWritingAssignment } from '@/components/widgets/Writing/writingAssignSubmit';
import { useActivityWallLibrary } from '@/hooks/useActivityWallLibrary';
import { useActivityWallAssignments } from '@/hooks/useActivityWallAssignments';
import { assignWall } from '@/utils/activityWallAssign';
import { writeSessionMirror } from '@/components/widgets/ActivityWall/hooks/useActivityWallSession';
import {
  assignVideoActivity,
  DEFAULT_VIDEO_PLAYER_SETTINGS,
} from '@/components/widgets/VideoActivityWidget/videoActivityAssign';
import {
  DEFAULT_QUIZ_BEHAVIOR,
  toAssessmentBehavior,
} from '@/utils/quizBehavior';
import { deriveSessionTargetsFromRosters } from '@/utils/resolveAssignmentTargets';
import { expandClassTargeting } from '@/utils/studentTargetRef';
import { setQuizStudentPaused } from '@/utils/quizStudentPause';
import type { ClassRoster, Student } from '@/types';
import {
  missingStudents,
  openFlashcardChecks,
  openGuidedLearningAssignments,
  openMiniAppAssignments,
  openWallAssignments,
  openWritingRecords,
  openQuizAssignments,
  openVideoAssignments,
  quizKey,
  rosterExtras,
  sampleTargeting,
  toFlashcardSet,
  toGuidedLearningSet,
  toMiniApp,
  toActivityWall,
  toWritingAssignment,
  toQuizData,
  toVideoActivityData,
  type CreatedItem,
  type FillKeyQuestion,
  type SampleClass,
  type SampleItem,
  type SampleKind,
} from './sampleDataPlan';

export type SampleJob = 'seed' | 'fill' | 'remove';

export interface SampleJobResult {
  job: SampleJob;
  /** Assignments that got new student work, for Fill in. */
  filled?: number;
}

type DemoRequest =
  | { action: 'prepare' | 'finish' | 'remove' | 'release' }
  | { action: 'seed'; created: CreatedItem[] }
  | { action: 'record'; item: CreatedItem }
  | {
      action: 'fill';
      kind: SampleKind;
      sessionId: string;
      key?: FillKeyQuestion[];
    };

interface PrepareResponse {
  classes: SampleClass[];
  items: SampleItem[];
  existing: CreatedItem[];
}
interface SeedResponse {
  end: { kind: SampleKind; sessionId: string }[];
  pause: string[];
  studentPauses: { sessionId: string; keys: string[] }[];
}
interface FillResponse {
  written: number;
  inProgressKeys: string[];
}
interface RemoveResponse {
  rosterIds: string[];
  library: { kind: SampleKind; libraryId: string; driveFileId: string }[];
}

const call = <T,>(req: DemoRequest): Promise<T> =>
  httpsCallable<DemoRequest, T>(functions, 'gradebookDemoV1', {
    timeout: 540_000,
  })(req).then((r) => r.data);

const ROSTER_WAIT_MS = 20_000;
const LIST_WAIT_MS = 15_000;

/** The one job in flight in this tab; it outlives the runner that started it. */
let activeJob: Promise<SampleJobResult> | null = null;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Polls until `ready` returns a value or the time runs out. */
async function until<T>(read: () => T | null, ms: number): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = read();
    if (v !== null) return v;
    if (Date.now() > end) throw new Error('Timed out waiting for data.');
    await wait(150);
  }
}

export const SampleDataRunner: React.FC<{
  job: SampleJob;
  onDone: (result: SampleJobResult | Error) => void;
}> = ({ job, onDone }) => {
  const { user, getAssignmentMode, canAccessFeature } = useAuth();
  const uid = user?.uid;
  const { rosters, addRoster, updateRoster, deleteRoster, addToast } =
    useDashboard();
  const quiz = useQuiz(uid);
  const { loadBankContentsForQuiz } = useBankSources(uid);
  const quizAssignments = useQuizAssignments(uid);
  const { setAssignmentTargets } = useSetAssignmentTargets();
  const va = useVideoActivity(uid);
  const vaAssignments = useVideoActivityAssignments(uid);
  const { createSession } = useVideoActivitySessionTeacher();
  const gl = useGuidedLearning(uid);
  const glAssignments = useGuidedLearningAssignments(uid);
  const { createSession: createGlSession } =
    useGuidedLearningSessionTeacher(uid);
  const fc = useFlashcardSets(uid);
  const fcAssignments = useFlashcardAssignments(uid);
  const maSessions = useMiniAppSessionTeacher();
  const maAssignments = useMiniAppAssignments(uid);
  const walls = useActivityWallLibrary(uid);
  const wallAssignments = useActivityWallAssignments(uid);
  const writingLibrary = useWritingAssignmentLibrary(uid);
  const writingSessions = useWritingAssignmentSessions(uid);
  // No toast per sample app: the job reports once when it ends.
  const maLibrary = useMiniAppLibrary({
    library: [],
    realLibrary: [],
    addToast: () => undefined,
  });

  // Latest values for the async job, which outlives many renders.
  const live = useRef({
    rosters,
    quizAssignments,
    vaAssignments,
    glAssignments,
    fcAssignments,
    maAssignments,
    writingSessions,
    wallAssignments,
  });
  useLayoutEffect(() => {
    live.current = {
      rosters,
      quizAssignments,
      vaAssignments,
      glAssignments,
      fcAssignments,
      maAssignments,
      writingSessions,
      wallAssignments,
    };
  });

  const sampleRosters = (slugs: readonly string[]): ClassRoster[] =>
    live.current.rosters.filter(
      (r) => !!r.testClassId && slugs.includes(r.testClassId)
    );

  /** Adds each sample class as a roster, or tops an older one up to its full size. */
  const importClasses = async (classes: SampleClass[]): Promise<void> => {
    const slugs = classes.map((c) => c.slug);
    for (const cls of classes) {
      const existing = live.current.rosters.find(
        (r) => r.testClassId === cls.slug
      );
      if (existing) {
        const added = missingStudents(cls, existing.students, () =>
          crypto.randomUUID()
        );
        const students = [...existing.students, ...added];
        if (added.length > 0)
          await updateRoster(existing.id, {
            students,
            ...rosterExtras(cls, students),
          });
        continue;
      }
      const students: Student[] = missingStudents(cls, [], () =>
        crypto.randomUUID()
      );
      await addRoster(
        cls.title,
        students,
        { testClassId: cls.slug },
        rosterExtras(cls, students)
      );
    }
    // The dashboard's roster list catches up from its listener.
    await until(() => {
      const list = sampleRosters(slugs);
      const full = classes.every((c) => {
        const r = list.find((x) => x.testClassId === c.slug);
        return !!r && r.students.length >= c.students.length;
      });
      return full ? list : null;
    }, ROSTER_WAIT_MS);
  };

  const assignQuiz = async (
    item: SampleItem,
    classes: ClassRoster[]
  ): Promise<CreatedItem> => {
    const data = toQuizData(item, crypto.randomUUID(), Date.now());
    const meta = await quiz.saveQuiz(data);
    const derived = deriveSessionTargetsFromRosters(classes);
    const { assignmentId } = await assignFromCourse({
      uid,
      meta,
      data,
      behavior: toAssessmentBehavior({
        ...structuredClone(DEFAULT_QUIZ_BEHAVIOR),
        attemptLimit: item.attemptLimit,
      }),
      targeting: sampleTargeting(item, classes),
      dueAt: item.dueAt,
      rosters: live.current.rosters,
      linkedRosterIds: derived.rosterIds,
      perClass: true,
      course: {
        className: 'Science 8',
        classIds: derived.classIds,
        rosterIds: derived.rosterIds,
        periodNames: derived.periodNames,
        classPeriodByClassId: derived.classPeriodByClassId,
      },
      teacherName: user?.displayName ?? undefined,
      plc: undefined,
      plcLibrary: [],
      deps: {
        loadBankContentsForQuiz,
        saveDriveSnapshot: quiz.saveDriveSnapshot,
        createAssignment: quizAssignments.createAssignment,
        setAssignmentTargets,
        setAssignmentTargetSkippedCount:
          quizAssignments.setAssignmentTargetSkippedCount,
        attachSyncLinkage: quiz.attachSyncLinkage,
        loadSyncedTranslations: quiz.loadSyncedTranslations,
      },
      notify: (message) => console.warn('[SampleData]', message),
      logScope: 'SampleDataRunner',
    });
    return {
      key: item.key,
      kind: 'quiz',
      sessionId: assignmentId,
      libraryId: meta.id,
      driveFileId: meta.driveFileId,
    };
  };

  const assignVideo = async (
    item: SampleItem,
    classes: ClassRoster[]
  ): Promise<CreatedItem> => {
    if (!user) throw new Error('Not signed in.');
    const data = toVideoActivityData(item, crypto.randomUUID(), Date.now());
    const meta = await va.saveActivity(data);
    const sessionId = await assignVideoActivity(
      {
        user,
        createSession,
        loadActivityData: va.loadActivityData,
        rosters: live.current.rosters,
        vaAssignmentMode: getAssignmentMode('videoActivity'),
        defaultSessionSettings: DEFAULT_VIDEO_PLAYER_SETTINGS,
        addToast,
      },
      meta,
      classes.map((r) => r.id),
      item.dueAt,
      sampleTargeting(item, classes)
    );
    return {
      key: item.key,
      kind: 'video-activity',
      sessionId,
      libraryId: meta.id,
      driveFileId: meta.driveFileId,
    };
  };

  const assignGl = async (
    item: SampleItem,
    classes: ClassRoster[]
  ): Promise<CreatedItem> => {
    const data = toGuidedLearningSet(
      item,
      crypto.randomUUID(),
      Date.now(),
      window.location.origin
    );
    const meta = await gl.saveSet(data);
    const { sessionId } = await assignGuidedLearning(
      {
        uid: uid ?? '',
        rosters: live.current.rosters,
        createSession: createGlSession,
        createAssignment: glAssignments.createAssignment,
        // Sample work needs a collecting assignment, whatever the org's default mode.
        assignmentMode: 'submissions',
        addToast,
      },
      data,
      'personal',
      classes.map((r) => r.id),
      { ...sampleTargeting(item, classes), dueAt: item.dueAt }
    );
    if (!sessionId) throw new Error('Guided Learning assign failed.');
    return {
      key: item.key,
      kind: 'guided-learning',
      sessionId,
      libraryId: meta.id,
      driveFileId: meta.driveFileId,
    };
  };

  const assignFlashcards = async (
    item: SampleItem,
    classes: ClassRoster[]
  ): Promise<CreatedItem> => {
    const set = toFlashcardSet(item, crypto.randomUUID(), Date.now());
    await fc.saveSet(set, { syncStudy: false, syncChecks: false });
    const sessionId = await submitFlashcardAssignment(
      {
        uid,
        createAssignment: fcAssignments.createAssignment,
        saveStandards: canAccessFeature('analysis'),
        addToast,
      },
      buildFlashcardAssignSubmission({
        set,
        // A multiple choice Check, so students get a score.
        form: {
          ...DEFAULT_FLASHCARD_ASSIGN_FORM,
          collectSubmission: true,
          checkMode: 'test',
          testTypes: ['mc'],
        },
        rosters: live.current.rosters,
        rosterIds: classes.map((r) => r.id),
        targeting: sampleTargeting(item, classes),
      })
    );
    return {
      key: item.key,
      kind: 'flashcards',
      sessionId,
      libraryId: set.id,
      driveFileId: '',
    };
  };

  const assignApp = async (
    item: SampleItem,
    classes: ClassRoster[]
  ): Promise<CreatedItem> => {
    if (!uid) throw new Error('Not signed in.');
    const { app, key } = toMiniApp(item, crypto.randomUUID(), Date.now());
    // The key first, as the editor saves it: never an app with questions and no key.
    await setDoc(doc(db, 'users', uid, 'mini_app_keys', app.id), key);
    await maLibrary.saveApp(app);
    const targeting = sampleTargeting(item, classes);
    const { sessionId } = await assignMiniApp(
      {
        uid,
        rosters: live.current.rosters,
        createSession: maSessions.createSession,
        createAssignment: maAssignments.createAssignment,
        setTargetSkippedCount: maAssignments.setTargetSkippedCount,
        saveStandards: canAccessFeature('analysis'),
        addToast,
      },
      {
        app,
        assignmentName: app.title,
        selectedRosters: classes,
        // Always scored results, so sample work shows whatever the account's flags are.
        mode: 'submissions',
        targeting: { ...targeting, workKind: 'work' },
        expandedTargeting: expandClassTargeting(targeting, {
          rosters: live.current.rosters,
          selectedRosterIds: classes.map((r) => r.id),
        }),
        results: { ...DEFAULT_MINI_APP_RESULTS, key },
        resultsWork: true,
      }
    );
    return {
      key: item.key,
      kind: 'mini-app',
      sessionId,
      libraryId: app.id,
      driveFileId: '',
    };
  };

  const assignWriting = async (
    item: SampleItem,
    classes: ClassRoster[]
  ): Promise<CreatedItem> => {
    const definition = toWritingAssignment(
      item,
      crypto.randomUUID(),
      Date.now()
    );
    await writingLibrary.saveAssignment(definition);
    const sessionId = await submitWritingAssignment(
      {
        uid,
        assign: writingSessions.assign,
        saveStandards: canAccessFeature('analysis'),
        targets: definition.targets,
        addToast,
      },
      buildWritingAssignSubmission({
        itemId: definition.id,
        rosters: live.current.rosters,
        classes: {
          classIds: classes.map((r) => r.id),
          studentsByClass: {},
        },
        targeting: sampleTargeting(item, classes),
        settings: {
          allowPaste: false,
          recordingNotice: true,
          studentCanViewRecord: false,
          spellCheck: true,
          timeLimitMinutes: null,
          tabWarningsEnabled: false,
          blockPrint: false,
        },
      })
    );
    return {
      key: item.key,
      kind: 'writing',
      sessionId,
      libraryId: definition.id,
      driveFileId: '',
    };
  };

  const assignWallItem = async (
    item: SampleItem,
    classes: ClassRoster[]
  ): Promise<CreatedItem> => {
    if (!uid) throw new Error('Not signed in.');
    const entry = toActivityWall(item, crypto.randomUUID(), Date.now());
    const plan = await assignWall({
      uid,
      entry,
      mode: 'shared',
      picked: classes,
      existing: live.current.wallAssignments.assignments,
      saveEntry: walls.saveActivity,
      writeMirror: (e) => writeSessionMirror(uid, e),
    });
    const sessionId = plan.assignments[0]?.sessionId;
    if (!sessionId) throw new Error('Activity Wall assign failed.');
    return {
      key: item.key,
      kind: 'activity-wall',
      sessionId,
      libraryId: entry.id,
      driveFileId: '',
    };
  };

  const pauseStudents = async (sessionId: string, keys: string[]) => {
    for (const key of keys) await setQuizStudentPaused(sessionId, key, true);
  };

  /** A paused sample quiz pauses two of its classes and leaves the rest open, so the rows show each class's status. */
  const pauseQuiz = async (id: string) => {
    const rows = await until(
      () =>
        live.current.quizAssignments.assignments.find((a) => a.id === id) ??
        null,
      LIST_WAIT_MS
    ).then((a) => a.periodAccess ?? {});
    const keys = Object.keys(rows)
      .sort((a, b) => rows[a].label.localeCompare(rows[b].label))
      .slice(0, 2);
    if (keys.length === 0 || !uid) {
      await quizAssignments.pauseAssignment(id);
      return;
    }
    const now = Date.now();
    const pairs = keys.flatMap((k) => [
      new FieldPath('periodAccess', k, 'state'),
      'paused',
      new FieldPath('periodAccess', k, 'pausedAt'),
      now,
    ]);
    const [first, value, ...rest] = pairs;
    const batch = writeBatch(db);
    for (const ref of [
      doc(db, 'quiz_sessions', id),
      doc(db, 'users', uid, 'quiz_assignments', id),
    ])
      batch.update(ref, first as FieldPath, value, ...rest);
    await batch.commit();
  };

  const seed = async (): Promise<SampleJobResult> => {
    const prep = await call<PrepareResponse>({ action: 'prepare' });
    await importClasses(prep.classes);
    const classes = sampleRosters(prep.classes.map((c) => c.slug));
    const created = [...prep.existing];
    for (const item of prep.items) {
      if (created.some((c) => c.key === item.key)) continue;
      const assign = {
        quiz: assignQuiz,
        'video-activity': assignVideo,
        'guided-learning': assignGl,
        flashcards: assignFlashcards,
        'mini-app': assignApp,
        writing: assignWriting,
        'activity-wall': assignWallItem,
      }[item.kind];
      const made = await assign(item, classes);
      // Recorded right away, so a later failure doesn't make this item again on the next Add.
      await call({ action: 'record', item: made });
      created.push(made);
    }
    const seeded = await call<SeedResponse>({ action: 'seed', created });
    for (const e of seeded.end) {
      if (e.kind === 'quiz')
        await quizAssignments.deactivateAssignment(e.sessionId);
      else if (e.kind === 'flashcards')
        await fcAssignments.endAssignment(e.sessionId);
      else if (e.kind === 'mini-app')
        await maAssignments.endAssignment(e.sessionId);
      else if (e.kind === 'writing') await writingSessions.end(e.sessionId);
      else await vaAssignments.deactivateAssignment(e.sessionId);
    }
    for (const id of seeded.pause) await pauseQuiz(id);
    for (const p of seeded.studentPauses)
      await pauseStudents(p.sessionId, p.keys);
    await call({ action: 'finish' });
    return { job: 'seed' };
  };

  const fill = async (): Promise<SampleJobResult> => {
    const sampleIds = new Set(
      live.current.rosters.filter((r) => !!r.testClassId).map((r) => r.id)
    );
    // Lists load from their listeners; wait for all of them first.
    await until(
      () =>
        live.current.quizAssignments.loading ||
        live.current.vaAssignments.loading ||
        live.current.glAssignments.loading ||
        live.current.fcAssignments.loading ||
        live.current.maAssignments.loading ||
        live.current.writingSessions.loading ||
        live.current.wallAssignments.loading
          ? null
          : true,
      LIST_WAIT_MS
    );
    let filled = 0;
    for (const a of openQuizAssignments(
      live.current.quizAssignments.assignments,
      sampleIds
    )) {
      const fileId =
        a.frozenDriveFileId ?? a.resolvedDriveFileId ?? a.quizDriveFileId;
      const data = await quiz.loadQuizData(fileId);
      const res = await call<FillResponse>({
        action: 'fill',
        kind: 'quiz',
        sessionId: a.id,
        key: quizKey(data.questions),
      });
      if (res.written > 0) filled++;
      await pauseStudents(a.id, res.inProgressKeys.slice(0, 1));
    }
    for (const a of openVideoAssignments(
      live.current.vaAssignments.assignments,
      sampleIds
    )) {
      const res = await call<FillResponse>({
        action: 'fill',
        kind: 'video-activity',
        sessionId: a.id,
      });
      if (res.written > 0) filled++;
    }
    for (const a of openGuidedLearningAssignments(
      live.current.glAssignments.assignments,
      sampleIds
    )) {
      const res = await call<FillResponse>({
        action: 'fill',
        kind: 'guided-learning',
        sessionId: a.id,
      });
      if (res.written > 0) filled++;
    }
    for (const a of openFlashcardChecks(
      live.current.fcAssignments.assignments,
      sampleIds
    )) {
      const res = await call<FillResponse>({
        action: 'fill',
        kind: 'flashcards',
        sessionId: a.sessionId,
      });
      if (res.written > 0) filled++;
    }
    for (const a of openMiniAppAssignments(
      live.current.maAssignments.assignments,
      sampleIds
    )) {
      const res = await call<FillResponse>({
        action: 'fill',
        kind: 'mini-app',
        sessionId: a.sessionId,
      });
      if (res.written > 0) filled++;
    }
    for (const r of openWritingRecords(
      live.current.writingSessions.records,
      sampleIds
    )) {
      const res = await call<FillResponse>({
        action: 'fill',
        kind: 'writing',
        sessionId: r.id,
      });
      if (res.written > 0) filled++;
    }
    for (const a of openWallAssignments(
      live.current.wallAssignments.assignments,
      sampleIds
    )) {
      const res = await call<FillResponse>({
        action: 'fill',
        kind: 'activity-wall',
        sessionId: a.sessionId,
      });
      if (res.written > 0) filled++;
    }
    return { job: 'fill', filled };
  };

  const remove = async (): Promise<SampleJobResult> => {
    const res = await call<RemoveResponse>({ action: 'remove' });
    for (const item of res.library) {
      if (item.kind === 'quiz')
        await quiz.deleteQuiz(item.libraryId, item.driveFileId);
      else if (item.kind === 'guided-learning')
        await gl.deleteSet(item.libraryId, item.driveFileId);
      else if (item.kind === 'flashcards') await fc.deleteSet(item.libraryId);
      else if (item.kind === 'writing')
        await writingLibrary.deleteAssignment(item.libraryId);
      else if (item.kind === 'activity-wall')
        await walls.deleteActivity(item.libraryId);
      else if (item.kind === 'mini-app' && uid) {
        await deleteDoc(doc(db, 'users', uid, 'miniapps', item.libraryId));
        await deleteDoc(doc(db, 'users', uid, 'mini_app_keys', item.libraryId));
      } else await va.deleteActivity(item.libraryId, item.driveFileId);
    }
    for (const id of res.rosterIds) await deleteRoster(id);
    return { job: 'remove' };
  };

  const run = useEffectEvent(async () => {
    // A remounted runner joins the job already running instead of starting a second one.
    activeJob ??= (
      job === 'seed'
        ? seed().catch(async (err: unknown) => {
            // Free the server's run lock so a retry can start; a lock held by another tab stays.
            if ((err as { code?: unknown }).code !== 'functions/already-exists')
              await call({ action: 'release' }).catch(() => undefined);
            throw err;
          })
        : job === 'fill'
          ? fill()
          : remove()
    ).finally(() => {
      activeJob = null;
    });
    try {
      onDone(await activeJob);
    } catch (err) {
      console.error('[SampleData] failed', err);
      onDone(err instanceof Error ? err : new Error(String(err)));
    }
  });

  // Starts the job once, when the runner mounts; Strict Mode's second mount keeps the ref.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void run();
  }, []);

  return null;
};
