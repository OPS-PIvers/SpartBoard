import { TextField } from '@/components/common/TextField';
import React, {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { SegmentedControl } from '@/components/common/SegmentedControl';
import { httpsCallable } from 'firebase/functions';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import { db, functions } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { useQuiz } from '@/hooks/useQuiz';
import { useQuizAssignments } from '@/hooks/useQuizAssignments';
import { useBankSources } from '@/hooks/useBankSources';
import { useVideoActivity } from '@/hooks/useVideoActivity';
import { useVideoActivityAssignments } from '@/hooks/useVideoActivityAssignments';
import { usePlcs } from '@/hooks/usePlcs';
import { usePlcQuizzes } from '@/hooks/usePlcQuizzes';
import { useRosters } from '@/hooks/useRosters';
import { useRubrics } from '@/hooks/useRubrics';
import { useSetAssignmentTargets } from '@/hooks/useSetAssignmentTargets';
import { useAssignAutoTranslate } from '@/hooks/useAssignAutoTranslate';
import type {
  PlcLinkage,
  QuizBehaviorSettings,
  QuizData,
  VideoActivitySessionOptions,
  VideoActivitySessionSettings,
} from '@/types';
import {
  AssignTargetingSection,
  EMPTY_ASSIGN_TARGETING_VALUE,
  toOverrideEditorQuestions,
  type AssignTargetingValue,
} from '@/components/common/library';
import {
  buildSetAssignmentTargetsPayload,
  expandClassTargeting,
  payloadRequiresCall,
} from '@/utils/studentTargetRef';
import { skippedTargetsToastMessage } from '@/utils/assignTargetingSkippedToast';
import { assignFromCourse } from '@/hooks/quizAssign/assignFromCourse';
import { getQuizAssignPrefill } from '@/utils/quizBehavior';
import { useLastQuizAssignSettings } from '@/hooks/useLastQuizAssignSettings';
import { InlineAssignStepBodies } from '@/components/common/library/assignStepper/InlineAssignStepBodies';
import { useLastVideoAssignSettings } from '@/hooks/useLastVideoAssignSettings';
import {
  videoRulesPrefill,
  videoRulesSessionFields,
  type VideoAssignRules,
} from '@/components/common/library/assignStepper/VideoRuleStepValues';
import {
  defaultWhenValue,
  type AssignWhenValue,
} from '@/components/common/library/assignStepper/assignWhenValue';
import { getVideoActivityBehavior } from '@/utils/videoActivityBehavior';
import { videoActivityMaxPoints } from '@/utils/videoActivityGrading';
import { buildPlcLinkage } from '@/utils/plcLinkage';
import { logError } from '@/utils/logError';
import { ensureGis, requestAccessToken } from './gisOAuth';
import { needsKeyMessage } from '@/utils/quizNeedsKey';
import {
  applyAvailability,
  availabilityBackwards,
} from '@/utils/assignAvailability';
import {
  ClipboardList,
  Video,
  Paperclip,
  CheckCircle2,
  type LucideIcon,
} from 'lucide-react';
import {
  AddonShell,
  AddonHeader,
  AddonCard,
  AddonButton,
  AddonStatus,
  AddonError,
  AddonSelect,
} from './AddonShell';
import { videoActivityPlayback } from '@/utils/videoActivityClip';
import { Checkbox } from '@/components/common/Checkbox';

const ADDON_TEACHER_SCOPES = [
  'openid',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
  'https://www.googleapis.com/auth/classroom.addons.teacher',
].join(' ');

const VA_SESSION_SETTINGS: VideoActivitySessionSettings = {
  autoPlay: false,
  requireCorrectAnswer: true,
  allowSkipping: false,
};

interface CreateAttachmentResult {
  attachmentId: string;
}

interface CreateAttachmentParams {
  accessToken: string;
  courseId: string;
  itemId: string;
  itemType: string;
  addOnToken: string;
  origin: string;
  title: string;
  quizCode?: string;
  sessionId?: string;
  kind?: 'quiz' | 'va';
  maxPoints?: number;
}

type ContentKind = 'quiz' | 'va';

interface ResolvedTargeting {
  classIds: string[];
  rosterIds: string[];
  periodNames: string[];
  classPeriodByClassId: Record<string, string>;
}

const TEACHER_TOKEN_REUSE_MS = 45 * 60 * 1000;

export const ClassroomAddonTeacherSpike: React.FC = () => {
  const params =
    typeof window === 'undefined'
      ? new URLSearchParams()
      : new URLSearchParams(window.location.search);
  const loginHint = params.get('login_hint') ?? undefined;
  const courseId = params.get('courseId') ?? '';
  const itemId = params.get('itemId') ?? '';
  const itemType = params.get('itemType') ?? 'courseWork';
  const addOnToken = params.get('addOnToken') ?? '';
  const existingAttachmentId = params.get('attachmentId') ?? '';

  const { user, signInWithGoogle, googleAccessToken } = useAuth();
  const lastVaRules = useLastVideoAssignSettings(user?.uid, true);
  const [editedVaRules, setEditedVaRules] = useState<{
    activityId: string;
    rules: VideoAssignRules;
  } | null>(null);
  const [windowOn, setWindowOn] = useState(false);
  const { lastUsed: lastAssignSettings, save: saveLastAssignSettings } =
    useLastQuizAssignSettings(user?.uid, true);
  const [assignWhen, setAssignWhen] = useState<AssignWhenValue>(() =>
    defaultWhenValue({
      activity: 'quiz',
      bellAvailable: false,
      manualAvailable: false,
    })
  );
  const [editedAssignSettings, setEditedAssignSettings] =
    useState<QuizBehaviorSettings | null>(null);
  const splitAssignSettings = useMemo(
    () => editedAssignSettings ?? getQuizAssignPrefill(lastAssignSettings),
    [editedAssignSettings, lastAssignSettings]
  );
  const {
    quizzes,
    loadQuizData,
    saveDriveSnapshot,
    attachSyncLinkage,
    loadSyncedTranslations,
    loading: quizzesLoading,
  } = useQuiz(user?.uid);
  const { loadBankContentsForQuiz } = useBankSources(user?.uid);
  const { createAssignment, setAssignmentTargetSkippedCount } =
    useQuizAssignments(user?.uid);
  const {
    activities,
    loadActivityData,
    loading: activitiesLoading,
  } = useVideoActivity(user?.uid);
  const { createAssignment: createVideoActivityAssignment } =
    useVideoActivityAssignments(user?.uid);
  const { plcs } = usePlcs();
  const { rosters } = useRosters(user && googleAccessToken ? user : null);
  const { rubrics } = useRubrics(user?.uid);
  const { setAssignmentTargets } = useSetAssignmentTargets();

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<ContentKind>('quiz');
  const teacherNameId = useId();
  const [selectedQuizId, setSelectedQuizId] = useState('');
  const [selectedActivityId, setSelectedActivityId] = useState('');
  const [attachmentId, setAttachmentId] = useState('');

  const defaultTeacherName =
    user?.displayName ?? user?.email?.split('@')[0] ?? '';
  const [teacherName, setTeacherName] = useState('');
  const [plcShareEnabled, setPlcShareEnabled] = useState(false);
  const [selectedPlcId, setSelectedPlcId] = useState('');
  const { quizzes: plcLibrary } = usePlcQuizzes(
    plcShareEnabled && selectedPlcId ? selectedPlcId : null
  );

  const append = useCallback((line: string) => {
    setStatusMsg(line);
  }, []);
  const { autoTranslateTargetedLocales } = useAssignAutoTranslate(append);

  const [assignTargeting, setAssignTargeting] = useState<AssignTargetingValue>(
    EMPTY_ASSIGN_TARGETING_VALUE
  );
  const [linkedRosterId, setLinkedRosterId] = useState<string | null>(null);
  useEffect(() => {
    if (!courseId) return;
    let cancelled = false;
    void (async () => {
      try {
        const snap = await getDoc(doc(db, 'classroom_course_links', courseId));
        const rosterId = snap.exists()
          ? (snap.data().rosterId as string | undefined)
          : undefined;
        if (!cancelled) setLinkedRosterId(rosterId ?? null);
      } catch {
        if (!cancelled) setLinkedRosterId(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [courseId]);
  const addonSelectedRosterIds = useMemo(
    () =>
      linkedRosterId && rosters.some((r) => r.id === linkedRosterId)
        ? [linkedRosterId]
        : [],
    [linkedRosterId, rosters]
  );
  const addonClassContext = useMemo(
    () => ({ rosters, selectedRosterIds: addonSelectedRosterIds }),
    [rosters, addonSelectedRosterIds]
  );
  const resolveWindow = useCallback(
    (): AssignTargetingValue =>
      windowOn
        ? applyAvailability(
            { ...assignTargeting, availability: assignWhen.availability },
            {
              enabled: true,
              rosters: rosters.filter((r) =>
                addonSelectedRosterIds.includes(r.id)
              ),
              bellWindow: undefined,
            }
          ).targeting
        : assignTargeting,
    [windowOn, assignWhen, assignTargeting, rosters, addonSelectedRosterIds]
  );
  const [targetingQuizData, setTargetingQuizData] = useState<QuizData | null>(
    null
  );
  const targetingQuizCacheRef = useRef<Map<string, QuizData>>(new Map());
  const loadedTargetingForRef = useRef<string | null>(null);

  const selectionKey = `${kind}:${kind === 'quiz' ? selectedQuizId : selectedActivityId}`;
  const [prevSelectionKey, setPrevSelectionKey] = useState(selectionKey);
  if (selectionKey !== prevSelectionKey) {
    setPrevSelectionKey(selectionKey);
    setAssignTargeting(EMPTY_ASSIGN_TARGETING_VALUE);
    setTargetingQuizData(
      // eslint-disable-next-line react-hooks/refs -- reads a fetch cache while adjusting state on selection change
      targetingQuizCacheRef.current.get(selectedQuizId) ?? null
    );
    // eslint-disable-next-line react-hooks/refs -- clears the loaded marker while adjusting state on selection change
    loadedTargetingForRef.current = null;
  }

  const handleExpandIndividualTargeting = useCallback(() => {
    if (kind !== 'quiz' || !selectedQuizId) return;
    const meta = quizzes.find((q) => q.id === selectedQuizId);
    if (!meta) return;
    const cached = targetingQuizCacheRef.current.get(meta.id);
    if (cached) {
      setTargetingQuizData(cached);
      return;
    }
    if (loadedTargetingForRef.current === meta.id) return;
    loadedTargetingForRef.current = meta.id;
    void loadQuizData(meta.driveFileId).then(
      (data) => {
        targetingQuizCacheRef.current.set(meta.id, data);
        if (loadedTargetingForRef.current === meta.id) {
          setTargetingQuizData(data);
        }
      },
      (err) => {
        loadedTargetingForRef.current = null;
        logError('TeacherDiscoveryRoute.loadQuizDataForTargeting', err, {
          quizId: meta.id,
        });
      }
    );
  }, [kind, selectedQuizId, quizzes, loadQuizData]);

  const selectedQuiz = useMemo(
    () => quizzes.find((q) => q.id === selectedQuizId),
    [quizzes, selectedQuizId]
  );
  const selectedActivity = useMemo(
    () => activities.find((a) => a.id === selectedActivityId),
    [activities, selectedActivityId]
  );
  const vaRules: VideoAssignRules | null = selectedActivity
    ? editedVaRules?.activityId === selectedActivity.id
      ? editedVaRules.rules
      : videoRulesPrefill(
          getVideoActivityBehavior(selectedActivity),
          lastVaRules.lastUsed,
          VA_SESSION_SETTINGS
        )
    : null;

  const signIn = useCallback(async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      append('Signing in to SpartBoard…');
      await signInWithGoogle();
      append('Signed in. Pick something to attach.');
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      append(`ERROR: ${message}`);
      setErrorMsg(`Couldn't sign in: ${message}`);
    } finally {
      setBusy(false);
    }
  }, [append, signInWithGoogle]);

  const teacherTokenRef = useRef<{ token: Promise<string>; at: number } | null>(
    null
  );
  const teacherAccessToken = useCallback((): Promise<string> => {
    const cached = teacherTokenRef.current;
    if (cached && Date.now() - cached.at < TEACHER_TOKEN_REUSE_MS) {
      return cached.token;
    }
    append('Granting Classroom add-on permission…');
    const token = (async () => {
      await ensureGis();
      return requestAccessToken(ADDON_TEACHER_SCOPES, loginHint);
    })().catch((err: unknown) => {
      teacherTokenRef.current = null;
      throw err;
    });
    teacherTokenRef.current = { token, at: Date.now() };
    return token;
  }, [append, loginHint]);

  const resolveClassTargeting =
    // eslint-disable-next-line react-hooks/preserve-manual-memoization -- deps narrowed to user?.uid on purpose
    useCallback(async (): Promise<ResolvedTargeting> => {
      const accessToken = await teacherAccessToken();
      const verify = httpsCallable<
        {
          accessToken: string;
          courseId: string;
          itemId: string;
          itemType: string;
          addOnToken: string;
        },
        { classIds: string[] }
      >(functions, 'verifyClassroomTeacherV1');
      let data: { classIds: string[] };
      try {
        ({ data } = await verify({
          accessToken,
          courseId,
          itemId,
          itemType,
          addOnToken,
        }));
      } catch (err) {
        teacherTokenRef.current = null;
        throw err;
      }
      const targeting: ResolvedTargeting = {
        classIds: data.classIds,
        rosterIds: [],
        periodNames: [],
        classPeriodByClassId: {},
      };
      const linkedClassId = data.classIds.find(
        (id) => !id.startsWith('classroom:')
      );
      if (!linkedClassId) {
        append(
          'Course not linked to a ClassLink class — students will be ' +
            'anonymous in the monitor. Link it from your roster to show names.'
        );
        return targeting;
      }
      append(`Course is linked to ClassLink class ${linkedClassId}.`);
      try {
        const linkSnap = await getDoc(
          doc(db, 'classroom_course_links', courseId)
        );
        const linkedRosterId = linkSnap.exists()
          ? (linkSnap.data().rosterId as string | undefined)
          : undefined;
        if (linkedRosterId && user?.uid) {
          let rosterName = 'Google Classroom';
          try {
            const rosterSnap = await getDoc(
              doc(db, 'users', user.uid, 'rosters', linkedRosterId)
            );
            const name = rosterSnap.exists()
              ? (rosterSnap.data().name as string | undefined)
              : undefined;
            if (name && name.length > 0) {
              rosterName = name;
            }
          } catch {
            // Keep the default rosterName; targeting is still valid.
          }
          targeting.rosterIds = [linkedRosterId];
          targeting.periodNames = [rosterName];
          targeting.classPeriodByClassId = { [linkedClassId]: rosterName };
        }
      } catch {
        // Targeting stands without the roster label.
      }
      return targeting;
    }, [
      append,
      courseId,
      itemId,
      itemType,
      addOnToken,
      teacherAccessToken,
      user?.uid,
    ]);

  const createAttachment = useCallback(
    async (
      title: string,
      contentParams:
        | { quizCode: string; kind: 'quiz'; maxPoints: number }
        | { sessionId: string; kind: 'va'; maxPoints: number }
    ): Promise<string> => {
      const accessToken = await teacherAccessToken();

      append('Creating the Classroom attachment…');
      const callable = httpsCallable<
        CreateAttachmentParams,
        CreateAttachmentResult
      >(functions, 'createClassroomAttachment');
      const { data } = await callable({
        accessToken,
        courseId,
        itemId,
        itemType,
        addOnToken,
        origin: window.location.origin,
        title,
        ...contentParams,
      });
      setAttachmentId(data.attachmentId);
      return data.attachmentId;
    },
    [append, courseId, itemId, itemType, addOnToken, teacherAccessToken]
  );

  const resolvePlcLinkageForAttach = useCallback((): PlcLinkage | undefined => {
    let plcLinkage: PlcLinkage | undefined;
    if (plcShareEnabled && !selectedPlcId) {
      append(
        'PLC sharing was on but no PLC was picked — attaching without it.'
      );
    }
    const selectedPlc = plcs.find((p) => p.id === selectedPlcId);
    if (plcShareEnabled && selectedPlcId && !selectedPlc) {
      append(
        'Selected PLC is no longer available — attaching without PLC sharing.'
      );
    }
    if (plcShareEnabled && selectedPlcId && selectedPlc && user) {
      plcLinkage = buildPlcLinkage(selectedPlc);
      if (plcLinkage) {
        append(`Results will pool with the "${plcLinkage.name}" PLC.`);
      }
    }
    return plcLinkage;
  }, [plcShareEnabled, selectedPlcId, plcs, user, append]);

  const attachQuiz = useCallback(async () => {
    if (!selectedQuiz) {
      append('Pick a quiz first.');
      return;
    }
    if ((selectedQuiz.needsKeyCount ?? 0) > 0) {
      setErrorMsg(needsKeyMessage(selectedQuiz.needsKeyCount ?? 0));
      return;
    }
    if (!googleAccessToken) {
      append('No Google Drive token — sign in to SpartBoard again.');
      return;
    }

    append(`Loading "${selectedQuiz.title}"…`);
    const quizData =
      targetingQuizCacheRef.current.get(selectedQuiz.id) ??
      (await loadQuizData(selectedQuiz.driveFileId));
    const windowTargeting = resolveWindow();
    const targeting = await resolveClassTargeting();

    append('Creating a class-targeted assignment…');
    const {
      assignmentId: sessionId,
      code,
      maxPoints,
    } = await assignFromCourse({
      uid: user?.uid,
      meta: selectedQuiz,
      data: quizData,
      behavior: splitAssignSettings,
      targeting: windowTargeting,
      dueAt: windowOn ? (windowTargeting.dueAt ?? null) : null,
      rosters,
      linkedRosterIds: addonSelectedRosterIds,
      course: { className: 'Google Classroom', ...targeting },
      teacherName: teacherName.trim() || defaultTeacherName,
      plc: plcs.find((p) => p.id === resolvePlcLinkageForAttach()?.id),
      plcLibrary,
      deps: {
        loadBankContentsForQuiz,
        saveDriveSnapshot,
        createAssignment,
        setAssignmentTargets,
        setAssignmentTargetSkippedCount,
        attachSyncLinkage,
        loadSyncedTranslations,
        autoTranslateTargetedLocales,
      },
      notify: (message) => append(message),
      logScope: 'TeacherDiscoveryRoute',
    });
    append(`Assignment created (join code ${code}).`);
    saveLastAssignSettings(splitAssignSettings);

    const attachmentId = await createAttachment(
      `SpartBoard: ${selectedQuiz.title}`,
      {
        quizCode: code,
        kind: 'quiz',
        maxPoints,
      }
    );
    append(
      `Attached "${selectedQuiz.title}". Students can now open it and take ` +
        'the quiz inside Classroom.'
    );

    if (user?.uid) {
      const classroomAttachment = {
        attachmentId,
        courseId,
        itemId,
        maxPoints,
        attachedAt: Date.now(),
      };
      try {
        await updateDoc(doc(db, 'quiz_sessions', sessionId), {
          classroomAttachment,
        });
        await updateDoc(
          doc(db, 'users', user.uid, 'quiz_assignments', sessionId),
          { classroomAttachment, updatedAt: Date.now() }
        );
      } catch (persistErr) {
        logError(
          'TeacherDiscoveryRoute.persistClassroomAttachment',
          persistErr,
          { sessionId, kind }
        );
        append(
          `Note: couldn't link this attachment for grade push (${
            persistErr instanceof Error
              ? persistErr.message
              : String(persistErr)
          }). The activity is still attached.`
        );
      }
    }
  }, [
    addonSelectedRosterIds,
    rosters,
    append,
    selectedQuiz,
    googleAccessToken,
    loadQuizData,
    loadBankContentsForQuiz,
    saveDriveSnapshot,
    resolveClassTargeting,
    createAssignment,
    createAttachment,
    resolvePlcLinkageForAttach,
    plcs,
    plcLibrary,
    attachSyncLinkage,
    loadSyncedTranslations,
    autoTranslateTargetedLocales,
    user,
    courseId,
    itemId,
    kind,
    teacherName,
    defaultTeacherName,
    windowOn,
    resolveWindow,
    setAssignmentTargets,
    setAssignmentTargetSkippedCount,
    saveLastAssignSettings,
    splitAssignSettings,
  ]);

  const attachVideoActivity = useCallback(async () => {
    if (!selectedActivity) {
      append('Pick a video activity first.');
      return;
    }
    if (!googleAccessToken) {
      append('No Google Drive token — sign in to SpartBoard again.');
      return;
    }

    append(`Loading "${selectedActivity.title}"…`);
    const activityData = await loadActivityData(selectedActivity.driveFileId);

    const maxPoints = videoActivityMaxPoints(activityData.questions);

    const targeting = await resolveClassTargeting();

    const behavior = getVideoActivityBehavior(selectedActivity);
    const effectiveTeacherName = teacherName.trim() || defaultTeacherName;
    const windowTargeting = resolveWindow();
    const dueAt = windowOn ? (windowTargeting.dueAt ?? null) : null;
    const fromRules = vaRules ? videoRulesSessionFields(vaRules) : null;
    const sessionOptions: VideoActivitySessionOptions = {
      ...(fromRules?.sessionOptions ?? {
        ...behavior.sessionOptions,
        attemptLimit: behavior.attemptLimit,
      }),
      ...(dueAt != null ? { dueAt, dueAtHasTime: true } : {}),
    };

    const plcLinkage = resolvePlcLinkageForAttach();

    append('Creating a class-targeted video-activity assignment…');
    const { id: sessionId } = await createVideoActivityAssignment(
      {
        id: selectedActivity.id,
        title: selectedActivity.title,
        driveFileId: selectedActivity.driveFileId,
        youtubeUrl: activityData.youtubeUrl,
        ...videoActivityPlayback(activityData),
        questions: activityData.questions,
      },
      {
        className: 'Google Classroom',
        sessionSettings: fromRules?.sessionSettings ?? VA_SESSION_SETTINGS,
        sessionOptions,
        ...(effectiveTeacherName ? { teacherName: effectiveTeacherName } : {}),
        ...(plcLinkage ? { plc: plcLinkage } : {}),
        ...(targeting.periodNames.length > 0
          ? { periodNames: targeting.periodNames }
          : {}),
      },
      'active',
      targeting.classIds,
      targeting.periodNames,
      targeting.rosterIds,
      undefined,
      {
        openAt: windowTargeting.openAt,
        closeAt: windowTargeting.closeAt,
        dueAt,
      }
    );
    append(`Video-activity session created (sessionId ${sessionId}).`);
    if (vaRules) lastVaRules.save(vaRules);

    const expandedTargeting = expandClassTargeting(
      windowTargeting,
      addonClassContext
    );
    if (
      user?.uid &&
      (expandedTargeting.targetGroupIds.length > 0 ||
        Object.keys(expandedTargeting.overridesByKey).length > 0)
    ) {
      await setDoc(
        doc(db, 'users', user.uid, 'video_activity_assignments', sessionId),
        {
          ...(expandedTargeting.targetGroupIds.length > 0
            ? { targetGroupIds: expandedTargeting.targetGroupIds }
            : {}),
          ...(Object.keys(expandedTargeting.overridesByKey).length > 0
            ? { overridesBySourcedId: expandedTargeting.overridesByKey }
            : {}),
        },
        { merge: true }
      );
    }

    {
      const payload = buildSetAssignmentTargetsPayload(
        undefined,
        expandedTargeting
      );
      if (payloadRequiresCall(payload))
        try {
          const result = await setAssignmentTargets({
            assignmentId: sessionId,
            kind: 'video-activity',
            sessionId,
            ...payload,
          });
          if (user?.uid) {
            await setDoc(
              doc(
                db,
                'users',
                user.uid,
                'video_activity_assignments',
                sessionId
              ),
              { targetSkippedCount: result.skipped.length },
              { merge: true }
            );
          }
          if (result.skipped.length > 0) {
            append(
              skippedTargetsToastMessage(
                result.skipped.length,
                result.skippedExclusions?.length ?? 0
              )
            );
          }
        } catch (targetErr) {
          logError('TeacherDiscoveryRoute.setAssignmentTargets', targetErr, {
            sessionId,
          });
          append(
            'Note: individual student targeting failed to save. The activity ' +
              'is still available to the whole class.'
          );
        }
    }

    const attachmentId = await createAttachment(
      `SpartBoard: ${selectedActivity.title}`,
      {
        sessionId,
        kind: 'va',
        maxPoints,
      }
    );
    append(
      `Attached "${selectedActivity.title}". Students can now open it and ` +
        'complete the video activity inside Classroom.'
    );

    if (user?.uid) {
      const classroomAttachment = {
        attachmentId,
        courseId,
        itemId,
        maxPoints,
        attachedAt: Date.now(),
      };
      try {
        await updateDoc(doc(db, 'video_activity_sessions', sessionId), {
          classroomAttachment,
        });
        await updateDoc(
          doc(db, 'users', user.uid, 'video_activity_assignments', sessionId),
          { classroomAttachment, updatedAt: Date.now() }
        );
      } catch (persistErr) {
        logError(
          'TeacherDiscoveryRoute.persistClassroomAttachment',
          persistErr,
          { sessionId, kind }
        );
        append(
          `Note: couldn't link this attachment for grade push (${
            persistErr instanceof Error
              ? persistErr.message
              : String(persistErr)
          }). The activity is still attached.`
        );
      }
    }
  }, [
    addonClassContext,
    append,
    selectedActivity,
    googleAccessToken,
    loadActivityData,
    resolveClassTargeting,
    createVideoActivityAssignment,
    createAttachment,
    resolvePlcLinkageForAttach,
    user,
    courseId,
    itemId,
    kind,
    teacherName,
    defaultTeacherName,
    windowOn,
    resolveWindow,
    setAssignmentTargets,
    vaRules,
    lastVaRules,
  ]);

  const runAttach = useCallback(async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      if (!courseId || !itemId) {
        append('Missing courseId/itemId in the URL.');
        setErrorMsg(
          'This assignment is missing its Classroom context. Re-open the ' +
            'SpartBoard add-on from the assignment.'
        );
        return;
      }
      if (!addOnToken) {
        append(
          'Missing addOnToken — this route must be opened as the Attachment ' +
            'Setup URI (discovery), not the teacher view.'
        );
        setErrorMsg(
          'This screen must be opened from the Classroom assignment’s add-on ' +
            'menu to attach an activity.'
        );
        return;
      }
      if (kind === 'quiz') {
        await attachQuiz();
      } else {
        await attachVideoActivity();
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      append(`ERROR: ${message}`);
      setErrorMsg(`Something went wrong: ${message}`);
    } finally {
      setBusy(false);
    }
  }, [
    append,
    courseId,
    itemId,
    addOnToken,
    kind,
    attachQuiz,
    attachVideoActivity,
  ]);

  const windowBackwards =
    windowOn &&
    availabilityBackwards(
      { ...assignTargeting, availability: assignWhen.availability },
      rosters.filter((r) => addonSelectedRosterIds.includes(r.id)),
      undefined
    );
  const canAttach = kind === 'quiz' ? !!selectedQuizId : !!selectedActivityId;

  const KIND_TABS: { value: ContentKind; label: string; icon: LucideIcon }[] = [
    { value: 'quiz', label: 'Quiz', icon: ClipboardList },
    { value: 'va', label: 'Video Activity', icon: Video },
  ];

  return (
    <AddonShell>
      <AddonHeader icon={Paperclip} title="Attach a SpartBoard activity" />

      {existingAttachmentId ? (
        <AddonCard className="p-5">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
            <p className="text-sm leading-relaxed text-slate-600">
              This activity is already attached. Students open it from the
              assignment to complete it.
            </p>
          </div>
        </AddonCard>
      ) : !user ? (
        <AddonCard className="p-6">
          <p className="mb-4 text-sm text-slate-500">
            Sign in with your school Google account to load your SpartBoard
            library.
          </p>
          <AddonButton onClick={() => void signIn()} loading={busy}>
            Sign in to SpartBoard
          </AddonButton>
        </AddonCard>
      ) : (
        <div className="space-y-4">
          {/* Segmented Quiz / Video Activity selector */}
          {/* no-tour-anchor: add-on page outside the tour surface */}
          <SegmentedControl
            fullWidth
            ariaLabel="Activity type"
            value={kind}
            onChange={setKind}
            options={KIND_TABS.map((tab) => ({
              value: tab.value,
              label: tab.label,
              icon: tab.icon,
              disabled: busy,
            }))}
          />

          {/* Library picker */}
          <AddonCard className="p-4">
            <label
              htmlFor={
                kind === 'quiz' ? 'addon-quiz-select' : 'addon-va-select'
              }
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              {kind === 'quiz' ? 'Quiz' : 'Video Activity'}
            </label>
            {kind === 'quiz' ? (
              <AddonSelect
                id="addon-quiz-select"
                ariaLabel="Quiz"
                value={selectedQuizId}
                onChange={setSelectedQuizId}
                disabled={busy || quizzesLoading}
                placeholder={
                  quizzesLoading
                    ? 'Loading your quizzes…'
                    : quizzes.length === 0
                      ? 'No quizzes in your library yet'
                      : 'Select a quiz…'
                }
                options={quizzes.map((q) => ({ value: q.id, label: q.title }))}
              />
            ) : (
              <AddonSelect
                id="addon-va-select"
                ariaLabel="Video Activity"
                value={selectedActivityId}
                onChange={setSelectedActivityId}
                disabled={busy || activitiesLoading}
                placeholder={
                  activitiesLoading
                    ? 'Loading your video activities…'
                    : activities.length === 0
                      ? 'No video activities in your library yet'
                      : 'Select a video activity…'
                }
                options={activities.map((a) => ({
                  value: a.id,
                  label: a.title,
                }))}
              />
            )}
          </AddonCard>

          {/* Per-assignment settings — parity with the normal SpartBoard
              assign flow. Shown only once something is selected; all fields
              are optional. Class targeting is auto-derived from the
              Classroom course link, so there's no class/roster picker here. */}
          {canAttach && (
            <AddonCard className="space-y-4 p-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Assignment settings
              </h2>

              <div>
                <label
                  htmlFor={teacherNameId}
                  className="mb-1.5 block text-sm font-medium text-slate-700"
                >
                  Your name{' '}
                  <span className="font-normal text-slate-500">(optional)</span>
                </label>
                <TextField
                  id={teacherNameId}
                  value={teacherName}
                  onChange={setTeacherName}
                  placeholder={defaultTeacherName || 'Teacher name'}
                  disabled={busy}
                />
              </div>

              {/* M17 schedule window + individual-student targeting. No due
                  picker here — Classroom's own composer owns the due date. */}
              <div className="space-y-3 border-t border-slate-200 pt-4">
                <InlineAssignStepBodies
                  activity={kind === 'quiz' ? 'quiz' : 'video'}
                  when={assignWhen}
                  onWhenChange={setAssignWhen}
                  windowOn={windowOn}
                  onWindowOnChange={setWindowOn}
                  rosters={rosters.filter((r) =>
                    addonSelectedRosterIds.includes(r.id)
                  )}
                  behavior={splitAssignSettings}
                  onBehaviorChange={setEditedAssignSettings}
                  videoRules={vaRules}
                  onVideoRulesChange={(rules) =>
                    selectedActivity &&
                    setEditedVaRules({
                      activityId: selectedActivity.id,
                      rules,
                    })
                  }
                  disabled={busy}
                />
                <AssignTargetingSection
                  rosters={rosters}
                  selectedRosterIds={addonSelectedRosterIds}
                  allowModifications={addonSelectedRosterIds.length > 0}
                  value={assignTargeting}
                  onChange={setAssignTargeting}
                  scheduleHidden
                  kind={kind === 'quiz' ? 'quiz' : 'video-activity'}
                  {...(kind === 'quiz'
                    ? {
                        quizContext: {
                          questions:
                            toOverrideEditorQuestions(targetingQuizData),
                          rubrics,
                        },
                      }
                    : {})}
                  onExpand={handleExpandIndividualTargeting}
                />
              </div>

              {/* PLC sharing applies to BOTH quizzes and video activities —
                  `buildPlcLinkage` is widget-agnostic, so the same control
                  drives the quiz and VA attach paths. */}
              {plcs.length > 0 && (
                <div className="space-y-2">
                  <label className="flex items-center gap-2.5 text-sm text-slate-700">
                    <Checkbox
                      checked={plcShareEnabled}
                      onChange={(checked) => {
                        const on = checked;
                        setPlcShareEnabled(on);
                        if (on && !selectedPlcId && plcs.length === 1) {
                          setSelectedPlcId(plcs[0].id);
                        }
                      }}
                      disabled={busy}
                    />
                    Share results with a PLC
                  </label>
                  {plcShareEnabled && (
                    <AddonSelect
                      ariaLabel="PLC to share results with"
                      value={selectedPlcId}
                      onChange={setSelectedPlcId}
                      disabled={busy}
                      placeholder="Select a PLC…"
                      options={plcs.map((p) => ({
                        value: p.id,
                        label: p.name,
                      }))}
                    />
                  )}
                </div>
              )}
            </AddonCard>
          )}

          <AddonButton
            onClick={() => void runAttach()}
            loading={busy}
            disabled={
              !canAttach ||
              windowBackwards ||
              (kind !== 'quiz' && !lastVaRules.loaded)
            }
            title={windowBackwards ? 'Closes before it opens.' : undefined}
            icon={Paperclip}
          >
            {kind === 'quiz' ? 'Attach quiz' : 'Attach video activity'}
          </AddonButton>
        </div>
      )}

      {attachmentId && (
        <AddonCard className="mt-4 border-emerald-200 bg-emerald-50 p-4">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
            <div>
              <p className="text-sm font-semibold text-slate-900">Attached</p>
              <p className="text-sm text-slate-600">
                Students can now open and complete this activity inside
                Classroom.
              </p>
            </div>
          </div>
        </AddonCard>
      )}

      <div className="mt-4 space-y-2">
        <AddonError message={errorMsg} />
        {/* Persistent (not busy-gated) so the terminal status — including a
            non-fatal warning like a failed grade-push linkage write — stays
            visible after the spinner clears. */}
        <AddonStatus message={statusMsg} busy={busy} />
      </div>
    </AddonShell>
  );
};

export default ClassroomAddonTeacherSpike;
