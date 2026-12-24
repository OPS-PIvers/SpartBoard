import React, {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { httpsCallable } from 'firebase/functions';
import { doc, setDoc } from 'firebase/firestore';
import {
  ClipboardList,
  Video,
  CheckCircle2,
  Send,
  type LucideIcon,
} from 'lucide-react';
import { db, functions } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import { ltiExchangeCallable } from './ltiExchangeCallable';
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
import { SegmentedControl } from '@/components/common/SegmentedControl';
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
import { buildPlcLinkage } from '@/utils/plcLinkage';
import { videoActivityMaxPoints } from '@/utils/videoActivityGrading';
import { logError } from '@/utils/logError';
import { isGoogleSession } from '@/utils/googleSession';
import { needsKeyMessage } from '@/utils/quizNeedsKey';
import {
  applyAvailability,
  availabilityBackwards,
} from '@/utils/assignAvailability';
import {
  AddonShell,
  AddonHeader,
  AddonCard,
  AddonButton,
  AddonStatus,
  AddonError,
  AddonSelect,
} from '@/components/classroomAddon/AddonShell';
import { videoActivityPlayback } from '@/utils/videoActivityClip';
import { Checkbox } from '@/components/common/Checkbox';

interface DeepLinkingSettings {
  deep_link_return_url?: string;
  data?: string;
}

interface LtiExchangeResult {
  isDeepLinking: boolean;
  contextId?: string | null;
  contextTitle?: string | null;
  deepLinking?: DeepLinkingSettings;
}

type SignDeepLinkResponseParams = {
  returnUrl: string;
  dlData?: string;
  title: string;
  maxPoints?: number;
  dueAt?: number;
} & ({ kind: 'quiz'; quizCode: string } | { kind: 'va'; sessionId: string });

interface SignDeepLinkResponseResult {
  jwt: string;
  returnUrl: string;
}

type Phase = 'exchanging' | 'ready' | 'error';
type ContentKind = 'quiz' | 'va';

const NO_CODE_MESSAGE =
  'No launch code found. Add SpartBoard from inside a Schoology course.';

const VA_SESSION_SETTINGS: VideoActivitySessionSettings = {
  autoPlay: false,
  requireCorrectAnswer: true,
  allowSkipping: false,
};

function isFramed(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.top !== window.self;
  } catch {
    return true;
  }
}

function postDeepLinkResponse(returnUrl: string, jwt: string): void {
  let parsed: URL | null;
  try {
    parsed = new URL(returnUrl);
  } catch {
    parsed = null;
  }
  if (
    !parsed ||
    parsed.protocol !== 'https:' ||
    !/(^|\.)schoology\.com$/.test(parsed.hostname)
  ) {
    throw new Error(
      'Refusing to submit the deep-link response: invalid or non-Schoology return URL.'
    );
  }

  const form = document.createElement('form');
  form.method = 'POST';
  form.action = parsed.href;
  const input = document.createElement('input');
  input.type = 'hidden';
  input.name = 'JWT';
  input.value = jwt;
  form.appendChild(input);
  document.body.appendChild(form);
  form.submit();
}

const LtiDeepLinkFlow: React.FC = () => {
  const code =
    typeof window === 'undefined'
      ? ''
      : (new URLSearchParams(window.location.search).get('lc') ?? '');
  const framed = isFramed();

  const [phase, setPhase] = useState<Phase>(code ? 'ready' : 'error');
  const [deepLinking, setDeepLinking] = useState<DeepLinkingSettings | null>(
    null
  );
  const [contextId, setContextId] = useState<string | null>(null);
  const [contextTitle, setContextTitle] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(
    code ? null : NO_CODE_MESSAGE
  );
  const autoTranslateTargetedLocales = useAssignAutoTranslate((message) =>
    setErrorMsg(message)
  );
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [kind, setKind] = useState<ContentKind>('quiz');
  const [selectedQuizId, setSelectedQuizId] = useState('');
  const [selectedActivityId, setSelectedActivityId] = useState('');
  const quizSelectId = useId();
  const vaSelectId = useId();
  const teacherNameId = useId();
  const ranRef = useRef(false);
  const createdRef = useRef<
    Map<
      string,
      | {
          kind: 'quiz';
          quizCode: string;
          maxPoints: number;
          dueAt: number | null;
        }
      | {
          kind: 'va';
          sessionId: string;
          maxPoints: number;
          dueAt: number | null;
        }
    >
  >(new Map());

  const { user, signInWithGoogle, googleAccessToken } = useAuth();
  const lastVaRules = useLastVideoAssignSettings(user?.uid, true);
  const [editedVaRules, setEditedVaRules] = useState<{
    activityId: string;
    rules: VideoAssignRules;
  } | null>(null);
  const { lastUsed: lastAssignSettings, save: saveLastAssignSettings } =
    useLastQuizAssignSettings(user?.uid, true);
  const [assignWhen, setAssignWhen] = useState<AssignWhenValue>(() =>
    defaultWhenValue({
      activity: 'quiz',
      bellAvailable: false,
      manualAvailable: false,
    })
  );
  const [assignWindowOn, setAssignWindowOn] = useState(false);
  const [editedAssignSettings, setEditedAssignSettings] =
    useState<QuizBehaviorSettings | null>(null);
  const splitAssignSettings = useMemo(
    () => editedAssignSettings ?? getQuizAssignPrefill(lastAssignSettings),
    [editedAssignSettings, lastAssignSettings]
  );
  const teacherReady = isGoogleSession(user) && !!googleAccessToken;
  const libraryUid = teacherReady ? user?.uid : undefined;
  const {
    quizzes,
    loadQuizData,
    saveDriveSnapshot,
    attachSyncLinkage,
    loadSyncedTranslations,
    loading: quizzesLoading,
  } = useQuiz(libraryUid);
  const { loadBankContentsForQuiz } = useBankSources(libraryUid);
  const { createAssignment, setAssignmentTargetSkippedCount } =
    useQuizAssignments(libraryUid);
  const {
    activities,
    loadActivityData,
    loading: activitiesLoading,
  } = useVideoActivity(libraryUid);
  const { createAssignment: createVideoActivityAssignment } =
    useVideoActivityAssignments(libraryUid);
  const { plcs } = usePlcs();
  const { rosters } = useRosters(teacherReady ? user : null);
  const ltiSelectedRosterIds = useMemo(() => {
    if (!contextId) return [];
    const matches = rosters.filter((r) => r.ltiContextId === contextId);
    return matches.length === 1 ? [matches[0].id] : [];
  }, [rosters, contextId]);
  const ltiClassContext = useMemo(
    () => ({ rosters, selectedRosterIds: ltiSelectedRosterIds }),
    [rosters, ltiSelectedRosterIds]
  );
  const { rubrics } = useRubrics(libraryUid);
  const { setAssignmentTargets } = useSetAssignmentTargets();

  const defaultTeacherName =
    user?.displayName ?? user?.email?.split('@')[0] ?? '';
  const [teacherName, setTeacherName] = useState('');
  const [plcShareEnabled, setPlcShareEnabled] = useState(false);
  const [selectedPlcId, setSelectedPlcId] = useState('');
  const { quizzes: plcLibrary } = usePlcQuizzes(
    plcShareEnabled && selectedPlcId ? selectedPlcId : null
  );
  const [assignTargeting, setAssignTargeting] = useState<AssignTargetingValue>(
    EMPTY_ASSIGN_TARGETING_VALUE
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
      // eslint-disable-next-line react-hooks/refs -- cache read in the adjust-state-while-rendering block
      targetingQuizCacheRef.current.get(selectedQuizId) ?? null
    );
    // eslint-disable-next-line react-hooks/refs -- reset with the adjust-state-while-rendering block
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
        if (loadedTargetingForRef.current === meta.id)
          setTargetingQuizData(data);
      },
      (err) => {
        loadedTargetingForRef.current = null;
        logError('LtiDeepLinkFlow.loadQuizDataForTargeting', err, {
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

  const windowBackwards =
    assignWindowOn &&
    availabilityBackwards(
      { ...assignTargeting, availability: assignWhen.availability },
      rosters.filter((r) => ltiSelectedRosterIds.includes(r.id)),
      undefined
    );
  const canAdd = kind === 'quiz' ? !!selectedQuizId : !!selectedActivityId;

  const continueTopLevel = useCallback(() => {
    try {
      if (window.top) window.top.location.href = window.location.href;
    } catch {
      /* sandbox blocked top navigation */
    }
  }, []);

  useEffect(() => {
    if (!code || !teacherReady || ranRef.current) return;
    ranRef.current = true;
    setPhase('exchanging');

    void (async () => {
      try {
        const exchange = ltiExchangeCallable<LtiExchangeResult>();
        const { data } = await exchange({ code });
        if (!data.isDeepLinking || !data.deepLinking?.deep_link_return_url) {
          setErrorMsg(
            'This launch is not a deep-linking request. Add SpartBoard from ' +
              'the course materials menu.'
          );
          setPhase('error');
          return;
        }
        setDeepLinking(data.deepLinking);
        setContextId(data.contextId ?? null);
        setContextTitle(data.contextTitle ?? null);
        setPhase('ready');
      } catch (e) {
        setErrorMsg(
          e instanceof Error ? e.message : 'Launch validation failed.'
        );
        setPhase('error');
      }
    })();
  }, [code, teacherReady]);

  const signIn = useCallback(async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await signInWithGoogle();
      // No success status here: the button's own spinner covers the popup, and
      // the next screen ("Validating…" then the picker) is itself the signal. A
      // lingering "Signed in. Pick a quiz to add." used to show before the picker
      // even appeared and stay under it afterward — confusing noise.
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setErrorMsg(`Couldn't sign in: ${message}`);
    } finally {
      setBusy(false);
    }
  }, [signInWithGoogle]);

  const resolvePlcLinkage = useCallback((): PlcLinkage | undefined => {
    if (!plcShareEnabled) return undefined;
    const selectedPlc = plcs.find((p) => p.id === selectedPlcId);
    if (!selectedPlcId || !selectedPlc || !user) {
      setErrorMsg(
        'PLC sharing was on but no PLC was available — adding without it.'
      );
      return undefined;
    }
    return buildPlcLinkage(selectedPlc);
  }, [plcShareEnabled, selectedPlcId, plcs, user]);

  const resolveWindow = useCallback((): {
    targeting: AssignTargetingValue;
    dueAt: number | null;
  } => {
    if (!assignWindowOn) return { targeting: assignTargeting, dueAt: null };
    const { targeting } = applyAvailability(
      { ...assignTargeting, availability: assignWhen.availability },
      {
        enabled: true,
        rosters: rosters.filter((r) => ltiSelectedRosterIds.includes(r.id)),
        bellWindow: undefined,
      }
    );
    return { targeting, dueAt: targeting.dueAt ?? null };
  }, [
    assignWhen,
    assignWindowOn,
    assignTargeting,
    rosters,
    ltiSelectedRosterIds,
  ]);

  const signAndReturn = useCallback(
    async (
      created:
        | {
            kind: 'quiz';
            quizCode: string;
            maxPoints: number;
            dueAt: number | null;
          }
        | {
            kind: 'va';
            sessionId: string;
            maxPoints: number;
            dueAt: number | null;
          },
      title: string,
      returnUrl: string
    ): Promise<void> => {
      const sign = httpsCallable<
        SignDeepLinkResponseParams,
        SignDeepLinkResponseResult
      >(functions, 'ltiSignDeepLinkResponseV1');
      const base = {
        returnUrl,
        ...(deepLinking?.data !== undefined
          ? { dlData: deepLinking.data }
          : {}),
        title,
        maxPoints: created.maxPoints,
        ...(created.dueAt ? { dueAt: created.dueAt } : {}),
      };
      const params: SignDeepLinkResponseParams =
        created.kind === 'quiz'
          ? { ...base, kind: 'quiz', quizCode: created.quizCode }
          : { ...base, kind: 'va', sessionId: created.sessionId };
      const { data } = await sign(params);

      setSubmitted(true);
      postDeepLinkResponse(data.returnUrl, data.jwt);
    },
    [deepLinking]
  );

  const addQuiz = useCallback(
    async (returnUrl: string): Promise<void> => {
      if (!selectedQuiz) return;
      if ((selectedQuiz.needsKeyCount ?? 0) > 0) {
        setErrorMsg(needsKeyMessage(selectedQuiz.needsKeyCount ?? 0));
        return;
      }

      const cacheKey = `quiz:${selectedQuiz.id}`;
      let created = createdRef.current.get(cacheKey);
      if (!created) {
        const quizData =
          targetingQuizCacheRef.current.get(selectedQuiz.id) ??
          (await loadQuizData(selectedQuiz.driveFileId));
        const resolvedWindow = resolveWindow();
        const dueAt = resolvedWindow.dueAt;
        const sectionName = contextTitle ?? '';
        const notices: string[] = [];
        const { code: quizCode, maxPoints } = await assignFromCourse({
          uid: user?.uid,
          meta: selectedQuiz,
          data: quizData,
          behavior: splitAssignSettings,
          targeting: resolvedWindow.targeting,
          dueAt,
          rosters,
          linkedRosterIds: ltiSelectedRosterIds,
          course: {
            className: 'Schoology',
            classIds: [`schoology:${contextId}`],
            rosterIds: [],
            periodNames: sectionName ? [sectionName] : [],
            classPeriodByClassId:
              sectionName && contextId
                ? { [`schoology:${contextId}`]: sectionName }
                : {},
          },
          teacherName: teacherName.trim() || defaultTeacherName,
          plc: plcs.find((p) => p.id === resolvePlcLinkage()?.id),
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
          notify: (message) => notices.push(message),
          logScope: 'LtiDeepLinkFlow',
        });
        if (notices.length > 0) setErrorMsg(notices.join(' '));
        created = { kind: 'quiz', quizCode, maxPoints, dueAt };
        createdRef.current.set(cacheKey, created);
        saveLastAssignSettings(splitAssignSettings);
      }

      await signAndReturn(created, selectedQuiz.title, returnUrl);
    },
    [
      user,
      rosters,
      ltiSelectedRosterIds,
      selectedQuiz,
      saveLastAssignSettings,
      splitAssignSettings,
      loadQuizData,
      loadBankContentsForQuiz,
      saveDriveSnapshot,
      createAssignment,
      contextId,
      contextTitle,
      teacherName,
      defaultTeacherName,
      resolveWindow,
      resolvePlcLinkage,
      signAndReturn,
      setAssignmentTargets,
      setAssignmentTargetSkippedCount,
      plcs,
      plcLibrary,
      attachSyncLinkage,
      loadSyncedTranslations,
      autoTranslateTargetedLocales,
    ]
  );

  const addVideoActivity = useCallback(
    async (returnUrl: string): Promise<void> => {
      if (!selectedActivity) return;

      const cacheKey = `va:${selectedActivity.id}`;
      let created = createdRef.current.get(cacheKey);
      if (!created) {
        const activityData = await loadActivityData(
          selectedActivity.driveFileId
        );

        const maxPoints = videoActivityMaxPoints(activityData.questions);
        const { targeting: windowTargeting, dueAt } = resolveWindow();

        const behavior = getVideoActivityBehavior(selectedActivity);
        const fromRules = vaRules ? videoRulesSessionFields(vaRules) : null;
        const sessionOptions: VideoActivitySessionOptions = {
          ...(fromRules?.sessionOptions ?? {
            ...behavior.sessionOptions,
            attemptLimit: behavior.attemptLimit,
          }),
          ...(dueAt ? { dueAt, dueAtHasTime: true } : {}),
        };

        const effectiveTeacherName = teacherName.trim() || defaultTeacherName;
        const plcLinkage = resolvePlcLinkage();

        const periodNames = contextTitle ? [contextTitle] : [];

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
            className: 'Schoology',
            sessionSettings: fromRules?.sessionSettings ?? VA_SESSION_SETTINGS,
            sessionOptions,
            ...(effectiveTeacherName
              ? { teacherName: effectiveTeacherName }
              : {}),
            ...(plcLinkage ? { plc: plcLinkage } : {}),
            ...(periodNames.length > 0 ? { periodNames } : {}),
          },
          'active',
          [`schoology:${contextId}`],
          periodNames,
          undefined,
          undefined,
          {
            openAt: windowTargeting.openAt,
            closeAt: windowTargeting.closeAt,
            dueAt,
          }
        );
        const expandedTargeting = expandClassTargeting(
          windowTargeting,
          ltiClassContext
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
                setErrorMsg(
                  skippedTargetsToastMessage(
                    result.skipped.length,
                    result.skippedExclusions?.length ?? 0
                  )
                );
              }
            } catch (targetErr) {
              logError('LtiDeepLinkFlow.setAssignmentTargets', targetErr, {
                sessionId,
              });
              setErrorMsg(
                'Added for the whole class, but individual student targeting ' +
                  'failed to save. Adjust it from the SpartBoard assignment.'
              );
            }
        }

        created = { kind: 'va', sessionId, maxPoints, dueAt };
        createdRef.current.set(cacheKey, created);
        if (vaRules) lastVaRules.save(vaRules);
      }

      await signAndReturn(created, selectedActivity.title, returnUrl);
    },
    [
      ltiClassContext,
      selectedActivity,
      loadActivityData,
      createVideoActivityAssignment,
      contextId,
      contextTitle,
      teacherName,
      defaultTeacherName,
      resolveWindow,
      resolvePlcLinkage,
      signAndReturn,
      setAssignmentTargets,
      user,
      vaRules,
      lastVaRules,
    ]
  );

  const add = useCallback(async () => {
    const returnUrl = deepLinking?.deep_link_return_url;
    if (!returnUrl) {
      setErrorMsg(
        'Missing the Schoology return URL — re-open SpartBoard from the ' +
          'course materials menu.'
      );
      return;
    }
    if (!contextId) {
      setErrorMsg(
        'Missing course context — re-open SpartBoard from the course.'
      );
      return;
    }

    setBusy(true);
    setErrorMsg(null);
    try {
      if (kind === 'quiz') {
        await addQuiz(returnUrl);
      } else {
        await addVideoActivity(returnUrl);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logError('LtiDeepLinkFlow.add', err, {
        kind,
        contentId: kind === 'quiz' ? selectedQuizId : selectedActivityId,
      });
      setErrorMsg(
        `Couldn't add the ${kind === 'quiz' ? 'quiz' : 'video activity'}: ${message}`
      );
      setSubmitted(false);
    } finally {
      setBusy(false);
    }
  }, [
    deepLinking,
    contextId,
    kind,
    addQuiz,
    addVideoActivity,
    selectedQuizId,
    selectedActivityId,
  ]);

  const KIND_TABS: { value: ContentKind; label: string; icon: LucideIcon }[] = [
    { value: 'quiz', label: 'Quiz', icon: ClipboardList },
    { value: 'va', label: 'Video Activity', icon: Video },
  ];

  return (
    <AddonShell>
      <AddonHeader
        icon={ClipboardList}
        title="Add a SpartBoard activity"
        subtitle="Scores post to the Schoology gradebook."
      />

      {phase === 'error' ? (
        <AddonError message={errorMsg} />
      ) : submitted ? (
        <AddonCard className="p-5">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500" />
            <p className="text-sm leading-relaxed text-slate-600">
              Adding your activity to Schoology…
            </p>
          </div>
        </AddonCard>
      ) : !teacherReady && !deepLinking ? (
        <AddonCard className="p-6">
          <p className="mb-4 text-sm text-slate-500">
            {user
              ? 'Sign in with your teacher Google account to load your SpartBoard library.'
              : 'Sign in with your school Google account to load your SpartBoard library.'}
          </p>
          <AddonButton onClick={() => void signIn()} loading={busy}>
            Sign in to SpartBoard
          </AddonButton>
          {framed && (
            <button
              type="button"
              onClick={continueTopLevel}
              className="mt-3 block text-xs text-slate-500 underline transition-colors hover:text-slate-600"
            >
              Trouble signing in? Continue in the full tab instead.
            </button>
          )}
        </AddonCard>
      ) : phase === 'exchanging' || !deepLinking ? (
        <div className="flex justify-center py-2">
          <AddonStatus message="Validating your Schoology launch…" busy />
        </div>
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
              htmlFor={kind === 'quiz' ? quizSelectId : vaSelectId}
              className="mb-1.5 block text-sm font-medium text-slate-700"
            >
              {kind === 'quiz' ? 'Select a quiz' : 'Select a video activity'}
            </label>
            {kind === 'quiz' ? (
              <AddonSelect
                id={quizSelectId}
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
                id={vaSelectId}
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

          {/* Per-assignment settings — parity with the normal SpartBoard assign
              flow + the Classroom add-on. Shown only once something is
              selected; all fields are optional. Class targeting is auto-derived
              from the Schoology launch context, so there's no class picker. */}
          {canAdd && (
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
                <input
                  id={teacherNameId}
                  type="text"
                  value={teacherName}
                  onChange={(e) => setTeacherName(e.target?.value ?? '')}
                  placeholder={defaultTeacherName || 'Teacher name'}
                  disabled={busy}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 transition placeholder:text-slate-400 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-light disabled:cursor-not-allowed disabled:opacity-50"
                />
              </div>

              {/* Availability & Due Date + individual-student targeting. */}
              <div className="space-y-3 border-t border-slate-200 pt-4">
                <InlineAssignStepBodies
                  activity={kind === 'quiz' ? 'quiz' : 'video'}
                  when={assignWhen}
                  onWhenChange={setAssignWhen}
                  windowOn={assignWindowOn}
                  onWindowOnChange={setAssignWindowOn}
                  rosters={rosters.filter((r) =>
                    ltiSelectedRosterIds.includes(r.id)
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
                  selectedRosterIds={ltiSelectedRosterIds}
                  allowModifications={ltiSelectedRosterIds.length > 0}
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
                  drives the quiz and VA paths. */}
              {plcs.length > 0 && (
                <div className="space-y-2">
                  <label className="flex items-center gap-2.5 text-sm text-slate-700">
                    <Checkbox
                      checked={plcShareEnabled}
                      onChange={(checked) => {
                        const on = checked ?? false;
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

          <div className="flex justify-center">
            <AddonButton
              onClick={() => void add()}
              loading={busy}
              disabled={
                !canAdd ||
                windowBackwards ||
                (kind !== 'quiz' && !lastVaRules.loaded)
              }
              title={windowBackwards ? 'Closes before it opens.' : undefined}
              icon={Send}
            >
              {kind === 'quiz'
                ? 'Add quiz to Schoology'
                : 'Add video activity to Schoology'}
            </AddonButton>
          </div>
        </div>
      )}

      {phase !== 'error' && !submitted && (
        <div className="mt-4">
          <AddonError message={errorMsg} />
        </div>
      )}
    </AddonShell>
  );
};

export const LtiDeepLinkPicker: React.FC = () => {
  return <LtiDeepLinkFlow />;
};

export default LtiDeepLinkPicker;
