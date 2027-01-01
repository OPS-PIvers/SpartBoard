import { SegmentedControl } from '@/components/common/SegmentedControl';
import React, {
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertTriangle,
  Circle,
  ClipboardCopy,
  Copy,
  Link2,
  ListEnd,
  ListStart,
  RefreshCw,
  ScanSearch,
  Trash2,
  X,
} from 'lucide-react';
import type {
  GuidedLearningSet,
  GuidedLearningStep,
  WebTourBinding,
  WebTourCheckResult,
  WebTourPicture,
  WebTourSuggestion,
} from '@/types';
import { Modal } from '@/components/common/Modal';
import { DashboardContext } from '@/context/DashboardContextValue';
import { useAuth } from '@/context/useAuth';
import { useDialog } from '@/context/useDialog';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { logError } from '@/utils/logError';
import { headerIconBtn } from '@/components/common/lightChrome';
import { buildNameMatcher } from '@/components/widgets/GuidedLearning/components/recorder/redaction';
import {
  buildWebTourPrompt,
  isDevProject,
} from '@/components/widgets/GuidedLearning/utils/claudePrompt';
import {
  deleteWebTourDraft,
  duplicateWebTourDraft,
  publishWebTour,
  saveWebTourDraft,
} from '@/components/tours/webTours';
import { usePublishedTour } from '@/components/tours/publishedTours';
import { loadTourRuns, type TourRun } from '@/components/tours/tourRuns';
import { tourPublishStatus } from '@/components/tours/tourSnapshot';
import { isWebTourSet } from '@/components/widgets/GuidedLearning/utils/liveTour';
import {
  TourShellHeader,
  TourShellOutline,
  TourShellOutlineFoot,
} from '@/components/tours/editor/shell/TourEditorShell';
import {
  cardInput,
  cardLabel,
  focusStepTitle,
} from '@/components/tours/editor/shell/stepCardParts';
import { tourMainAction } from '@/components/tours/editor/shell/tourMainAction';
import type {
  TourShellAdapter,
  TourShellMenuItem,
  TourShellNotice,
  TourShellStepMenuItem,
  TourShellStep,
} from '@/components/tours/editor/shell/types';
import { isHardHit, toUrlPattern } from './studentData';
import { scrubLocator, toWebStep } from './recordedSteps';
import { uploadCapturedPicture, uploadRecordedPicture } from './intakeSave';
import type { RecordedWebStep } from './recorderProtocol';
import { useWebTourRecorder, type RecorderLink } from './useWebTourRecorder';
import { buildTourUrl } from './tourLinks';
import { useCopyWebTourLink } from './useCopyWebTourLink';
import { hubStepsOf, pageUrlOf, startUrlOf, type HubStep } from './webTourHub';
import {
  PAGE_BAR_PROTOCOL,
  PICK_IN_CHECK_PROTOCOL,
  PLAY_TO_PROTOCOL,
  RECORD_BAR_PROTOCOL,
  RESUME_PROTOCOL,
  type SuggestPicture,
} from './extensionProtocol';
import { PageField } from './WebConditionFields';
import {
  canCheckWebTours,
  pingExtension,
  REPICK_PROTOCOL,
} from './extensionClient';
import { useWebTourCheck } from './useWebTourCheck';
import {
  applyFix,
  clearFoundSuggestion,
  dismissFix,
  fixKey,
  localCheckSuggestion,
  recordCheckSuggestion,
  runSuggestions,
  sharedCheckSuggestion,
  suggestionFor,
  withCheckPicture,
  withStoredPicture,
} from './webTourFixes';
import {
  acceptWeakMatch,
  assertPublishable,
  checkPasses,
  confirmPictures,
  currentCheckResults,
  hideStudentData,
  isConfirmedWeak,
  needsFixOnSite,
  picturesNeedConfirm,
  publishBlockers,
  recordCheckResult,
  reviewEntries,
  startCheckRun,
  type HiddenText,
} from './webStepReview';
import { PublishCheck } from './webEditorParts';
import { usePublicLinkControls } from '@/components/tours/publicLink/usePublicLinkControls';
import { PictureCache, withLoadablePicture } from './webPictures';
import { sendTourToFreshservice, useCanFreshservice } from './freshservice';
import { useTourAuthor } from './useTourAuthor';
import { useStepsLabels } from '@/components/tours/steps/useStepsLabels';
import {
  CHECK_LABEL,
  insertAt,
  newMessageStep,
  showWhenProblem,
  webStepNeedsText,
  webTargetLabel,
  type WebStep,
} from './webEditorModel';
import { WebPictureStage } from './WebPictureStage';
import { WebStepCard } from './WebStepCard';
import { WebMessageCard } from './WebMessageCard';
import { isMessageStep } from './tourSequence';
import { WebTourGoalField, WebWritingStrip } from './WebTourWriting';
import { useWebTourWriting } from './useWebTourWriting';
import { useWebTourDraft } from './useWebTourDraft';
import { useWebPictureTools } from './useWebPictureTools';
import { changedPictureSteps } from './pictureChange';
import { webTourEditorDevSeed } from './webEditorDevSeed';
import { copyText } from '@/utils/copyText';
import { IconButton } from '@/components/common/IconButton';

const withoutWritten = ({ written: _written, ...rest }: WebTourBinding) => rest;

const LINK_COPY: Record<RecorderLink, string> = {
  off: '',
  connecting: 'Connecting to the Spartboard extension...',
  connected:
    'Recorder ready. On the website, open the Spartboard extension, press Record and click through.',
  unavailable:
    "The Spartboard extension isn't installed, or Chrome isn't signed in with your Orono staff account.",
};

const newWebStep = (after: WebStep | undefined): WebStep => ({
  id: crypto.randomUUID(),
  xPct: 50,
  yPct: 50,
  imageIndex: 0,
  interactionType: 'tooltip',
  label: '',
  text: '',
  web: {
    urlPattern: after?.web?.urlPattern ?? '*',
    action: 'click',
    locator: {},
  },
});

const insertAfter = (
  steps: GuidedLearningStep[],
  afterId: string | null,
  added: GuidedLearningStep
): GuidedLearningStep[] => {
  const at = afterId ? steps.findIndex((s) => s.id === afterId) : -1;
  const next = [...steps];
  next.splice(at < 0 ? steps.length : at + 1, 0, added);
  return next;
};

export const WebTourEditor: React.FC<{
  initial: GuidedLearningSet;
  onClose: () => void;
  initialStepId?: string;
  startCheck?: boolean;
  startFix?: boolean;
}> = ({ initial, onClose, initialStepId, startCheck, startFix }) => {
  const [current, setCurrent] = useState(initial);
  return (
    <WebTourEditorBody
      key={current.id}
      initial={current}
      onClose={onClose}
      onOpen={setCurrent}
      initialStepId={current.id === initial.id ? initialStepId : undefined}
      startCheck={startCheck && current.id === initial.id}
      startFix={startFix && current.id === initial.id}
    />
  );
};

const WebTourEditorBody: React.FC<{
  initial: GuidedLearningSet;
  onClose: () => void;
  onOpen: (set: GuidedLearningSet) => void;
  initialStepId?: string;
  startCheck?: boolean;
  startFix?: boolean;
}> = ({
  initial,
  onClose,
  onOpen,
  initialStepId,
  startCheck: startCheckOnOpen,
  startFix,
}) => {
  const { user, isAdmin, canAccessFeature } = useAuth();
  const canFresh = useCanFreshservice();
  const access = useTourAuthor();
  const canDelete = !!isAdmin || (!!user && initial.authorUid === user.uid);
  const stepsLabels = useStepsLabels();
  const uid = user?.uid ?? '';
  const canCopyForClaude = canAccessFeature('claude-connector');
  const { showConfirm } = useDialog();
  const rosters = useContext(DashboardContext)?.rosters;
  const matcher = useMemo(
    () => buildNameMatcher((rosters ?? []).flatMap((r) => r.students)),
    [rosters]
  );
  const pictureCache = useMemo(() => new Map<string, Promise<Blob>>(), []);
  const [status, setStatus] = useState('');
  const draft = useWebTourDraft(initial, (by) =>
    setStatus(
      by
        ? `Loaded ${by}'s changes to this tour. Undo brings back yours.`
        : 'Loaded new changes to this tour. Undo brings back yours.'
    )
  );
  const { set, latest, change, saveNow, saveCheck, saveFixes } = draft;
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'steps' | 'settings'>('steps');
  const [selectedId, setSelectedId] = useState<string | null>(() =>
    initialStepId && initial.steps.some((s) => s.id === initialStepId)
      ? initialStepId
      : (initial.steps[0]?.id ?? null)
  );
  const [pictureSelected, setPictureSelected] = useState(false);
  const [check, setCheck] = useState<{
    hidden: HiddenText[];
    askPictures: boolean;
  } | null>(null);
  const [extensionCanFix, setCanFix] = useState(false);
  const [extensionCanCheck, setCanCheck] = useState(false);
  const [playProtocol, setPlayProtocol] = useState(0);
  const copyLink = useCopyWebTourLink();
  const published = usePublishedTour(initial.id);
  const live =
    published.tour && isWebTourSet(published.tour.set) ? published.tour : null;
  const publicLink = usePublicLinkControls({
    setId: initial.id,
    menuCopies: true,
    author: access.author,
    published:
      webTourEditorDevSeed()?.publishedSet ??
      (published.loaded ? (live?.set ?? null) : undefined),
  });
  const [runs, setRuns] = useState<TourRun[] | null>(null);
  const publishing = useRef(false);
  const recordAfter = useRef<string | null>(null);
  const [recordAt, setRecordAt] = useState<string | null>(null);
  const [notice, setNotice] = useState<TourShellNotice | null>(null);
  const siteAt = useRef<string | null>(null);
  const headedFor = useRef<string | null>(null);
  const askAgain = useRef<(() => void) | null>(null);
  const recordBatch = useRef<string | null>(null);
  const recordedIds = useRef<string[]>([]);
  const [newSteps, setNewSteps] = useState<ReadonlySet<string>>();
  const fixedOnSite = useRef(0);
  const [onSite, setOnSite] = useState(false);
  const [viaPanel, setViaPanel] = useState(false);
  const retaking = useRef(new Set<string>());
  const [ownFixes, setOwnFixes] = useState<Record<string, WebTourSuggestion>>(
    {}
  );
  const forgetOwnFix = (stepId: string) =>
    setOwnFixes((cur) => {
      if (!cur[stepId]) return cur;
      const { [stepId]: _gone, ...rest } = cur;
      return rest;
    });

  useEffect(() => {
    let cancelled = false;
    void pingExtension().then((s) => {
      if (cancelled) return;
      setCanFix(s.kind === 'ready' && s.protocol >= REPICK_PROTOCOL);
      setCanCheck(canCheckWebTours(s));
      setPlayProtocol(s.kind === 'ready' ? s.protocol : 0);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadTourRuns(initial.id)
      .then((r) => {
        if (!cancelled) setRuns(r);
      })
      .catch((err: unknown) =>
        logError('web tour runs', err, { setId: initial.id })
      );
    return () => {
      cancelled = true;
    };
  }, [initial.id]);

  const attachFixPicture = async (
    stepId: string,
    captured: SuggestPicture,
    own: WebTourSuggestion | null,
    shared: WebTourSuggestion | null
  ) => {
    const uploaded = await uploadCapturedPicture(
      captured,
      latest.current.id
    ).catch((err: unknown) => {
      logError('web tour fix picture', err, { setId: latest.current.id });
      return undefined;
    });
    if (!uploaded || draft.deleted.current) return;
    const picture: WebTourPicture = { ...uploaded, handBlurred: false };
    if (shared) {
      const key = fixKey(shared.locator);
      saveFixes((s) => withCheckPicture(s, stepId, key, picture));
    }
    if (!own) return;
    const ownKey = fixKey(own.locator);
    setOwnFixes((cur) => {
      const fix = cur[stepId];
      if (!fix || fixKey(fix.locator) !== ownKey) return cur;
      return { ...cur, [stepId]: { ...fix, picture } };
    });
  };

  const checker = useWebTourCheck({
    onStart: (sig) => saveCheck((s) => startCheckRun(s, uid, sig)),
    onResult: (sig, stepId, result) => {
      saveCheck((s) => recordCheckResult(s, sig, stepId, result));
      if (result === 'found') {
        forgetOwnFix(stepId);
        saveFixes((s) => clearFoundSuggestion(s, stepId));
      }
    },
    onSuggest: (sig, stepId, locator, captured) => {
      const at = Date.now();
      const own = localCheckSuggestion(
        latest.current,
        sig,
        stepId,
        locator,
        at,
        matcher
      );
      if (own)
        setOwnFixes((cur) => ({
          ...cur,
          [stepId]: withStoredPicture(cur[stepId], own),
        }));
      const shared = sharedCheckSuggestion(
        latest.current,
        sig,
        stepId,
        locator,
        at,
        matcher
      );
      saveFixes((s) =>
        recordCheckSuggestion(s, sig, stepId, locator, at, matcher)
      );
      if (captured && (own || shared))
        void attachFixPicture(stepId, captured, own, shared);
    },
    onStatus: setStatus,
    summary: () => {
      const results = currentCheckResults(latest.current) ?? {};
      const targeted = latest.current.steps.filter((s) => s.web);
      const found = targeted.filter((s) => results[s.id] === 'found').length;
      const fixed = fixedOnSite.current;
      return [
        found === targeted.length
          ? `All ${found} ${found === 1 ? 'step' : 'steps'} found.`
          : `${found} of ${targeted.length} steps found.`,
        fixed > 0 ? `${fixed} fixed on the site.` : '',
      ]
        .filter(Boolean)
        .join(' ');
    },
  });

  const writing = useWebTourWriting({
    set,
    change,
    flush: draft.flush,
    onStatus: setStatus,
  });

  const select = (id: string | null) => {
    setNewSteps(undefined);
    setSelectedId(id);
    setPictureSelected(false);
  };

  const onStep = async (recorded: RecordedWebStep) => {
    if (publishing.current) throw new Error('Publishing; the step is re-sent');
    const cur = latest.current;
    if (cur.steps.some((s) => s.id === recorded.id)) {
      if (draft.deleted.current) throw new Error('Tour deleted');
      await saveWebTourDraft(cur);
      return;
    }
    const picture = await uploadRecordedPicture(recorded, cur.id);
    if (draft.deleted.current) throw new Error('Tour deleted');
    const after = recordAfter.current;
    await saveNow(
      {
        ...latest.current,
        steps: insertAfter(
          latest.current.steps,
          after,
          toWebStep(recorded, picture)
        ),
      },
      true,
      recordBatch.current ?? undefined
    );
    if (recordBatch.current) recordedIds.current.push(recorded.id);
    if (after) {
      recordAfter.current = recorded.id;
      setRecordAt(recorded.id);
    }
    select(recorded.id);
  };

  const onRepicked = async (recorded: RecordedWebStep) => {
    if (publishing.current) throw new Error('Publishing; the step is re-sent');
    const index = latest.current.steps.findIndex((s) => s.id === recorded.id);
    const target = latest.current.steps[index];
    if (!target?.web) return;
    const picture = await uploadRecordedPicture(recorded, latest.current.id);
    if (draft.deleted.current) throw new Error('Tour deleted');
    const retake = retaking.current.delete(recorded.id);
    const web = retake
      ? {
          ...target.web,
          ...(picture
            ? {
                picture: {
                  ...picture,
                  ...(target.web.picture?.markup
                    ? { markup: target.web.picture.markup }
                    : {}),
                },
              }
            : {}),
        }
      : {
          ...withoutWritten(target.web),
          urlPattern: toUrlPattern(recorded.urlPattern) ?? '*',
          locator: scrubLocator(recorded.locator),
          ...(picture ? { picture } : {}),
        };
    await saveNow({
      ...latest.current,
      steps: latest.current.steps.map((s) =>
        s.id === recorded.id ? { ...s, web } : s
      ),
    });
    siteAt.current =
      recorded.id === headedFor.current ? afterStep(recorded.id) : null;
    setStatus(
      retake
        ? `Step ${index + 1} has a new picture.`
        : `Step ${index + 1} was fixed.`
    );
  };

  const recorder = useWebTourRecorder({
    setId: set.id,
    title: set.title,
    onStep,
    onRepicked,
    onRestart: () => {
      siteAt.current = null;
      askAgain.current?.();
    },
    onRecheck: () => {
      fixedOnSite.current += 1;
      siteAt.current = null;
      void checker.start(latest.current, playProtocol);
    },
    onRecordEnded: (added, failed) => {
      setOnSite(false);
      recordBatch.current = null;
      if (added > 0) setNewSteps(new Set(recordedIds.current));
      siteAt.current = failed
        ? null
        : added === 0
          ? headedFor.current
          : recordAfter.current
            ? afterStep(recordAfter.current)
            : null;
      setStatus(
        failed
          ? "The site couldn't be opened. Check the step's page and try again."
          : added > 0
            ? `${added} ${added === 1 ? 'step' : 'steps'} added.`
            : ''
      );
    },
    onFixEnded: (stepId, why) => {
      retaking.current.delete(stepId);
      siteAt.current = why === 'cancelled' ? headedFor.current : null;
      setStatus(
        why === 'failed'
          ? "The site couldn't be opened. Check the step's page and try again."
          : ''
      );
    },
  });

  const startCheck = (fromStepId?: string) => {
    fixedOnSite.current = 0;
    siteAt.current = null;
    if (playProtocol >= PICK_IN_CHECK_PROTOCOL && recorder.link === 'off')
      recorder.connect();
    void checker.start(latest.current, playProtocol, fromStepId);
  };
  const beginCheck = useEffectEvent(() => startCheck());
  useEffect(() => {
    if (startCheckOnOpen && extensionCanCheck) beginCheck();
  }, [startCheckOnOpen, extensionCanCheck]);

  useEffect(() => {
    if (recorder.link === 'off' || recorder.link === 'unavailable')
      recordBatch.current = null;
  }, [recorder.link]);
  const siteRecording =
    onSite && recorder.link !== 'off' && recorder.link !== 'unavailable';
  const panelRecording = viaPanel && recorder.link === 'connected';
  if (viaPanel && (recorder.link === 'off' || recorder.link === 'unavailable'))
    setViaPanel(false);

  const steps = set.steps as WebStep[];
  const selectedIndex = Math.max(
    0,
    steps.findIndex((s) => s.id === selectedId)
  );
  const selected = steps[selectedIndex] as WebStep | undefined;
  const blockers = publishBlockers(set, matcher);
  const unchecked = blockers.some((b) => b.kind === 'unchecked');
  const notWeb = blockers.some((b) => b.kind === 'not-web');
  const noTarget = blockers.some((b) => b.kind === 'no-target');
  const emptyMessage = blockers.some((b) => b.kind === 'empty-message');
  const checkResults = currentCheckResults(set);
  const confirmed = new Set(
    checkResults
      ? steps
          .filter((s) => isConfirmedWeak(set.webTourChecked, s))
          .map((s) => s.id)
      : []
  );
  const weakLeft =
    !!checkResults &&
    steps.some((s) => checkResults[s.id] === 'weak' && !confirmed.has(s.id));
  const fromRuns = useMemo(
    () =>
      runs && live
        ? runSuggestions(runs, live.publishedAt, live.set.steps, matcher)
        : new Map<string, WebTourSuggestion>(),
    [runs, live, matcher]
  );
  const fixes = new Map(
    steps.flatMap((s) => {
      const fix = suggestionFor(set, s, fromRuns, ownFixes[s.id]);
      return fix ? [[s.id, fix] as const] : [];
    })
  );

  const applyStepFix = (stepId: string, fix: WebTourSuggestion) => {
    forgetOwnFix(stepId);
    change((s) => applyFix(s, stepId, fix));
  };

  const applyRunFix = async (stepId: string, fix: WebTourSuggestion) => {
    const checked = await withLoadablePicture(fix);
    const now = latest.current.steps.find((s) => s.id === stepId);
    if (draft.deleted.current || publishing.current) return;
    if (!now?.web || fixKey(now.web.locator) !== fix.base) return;
    applyStepFix(stepId, checked);
  };

  const updateStep = (id: string, step: GuidedLearningStep, field?: string) =>
    change(
      (cur) => ({
        ...cur,
        steps: cur.steps.map((s) => (s.id === id ? step : s)),
      }),
      field ? `${id}:${field}` : undefined
    );

  const moveStep = (id: string, to: number) => {
    siteAt.current = null;
    change((cur) => {
      const from = cur.steps.findIndex((s) => s.id === id);
      const at = Math.min(Math.max(to, 0), cur.steps.length - 1);
      if (from < 0 || from === at) return cur;
      const next = [...cur.steps];
      const [moved] = next.splice(from, 1);
      next.splice(at, 0, moved);
      return { ...cur, steps: next };
    });
  };

  const deleteStep = (id: string) => {
    const i = steps.findIndex((s) => s.id === id);
    const removed = steps[i];
    if (!removed) return;
    siteAt.current = null;
    select(steps[i + 1]?.id ?? steps[i - 1]?.id ?? null);
    change((cur) => ({
      ...cur,
      steps: cur.steps.filter((s) => s.id !== id),
    }));
    setNotice({
      key: id,
      text: `Step ${i + 1} deleted.`,
      actionLabel: 'Undo',
      onAction: () => {
        change((cur) =>
          cur.steps.some((s) => s.id === id)
            ? cur
            : { ...cur, steps: insertAt(cur.steps, i, removed) }
        );
        select(id);
        setNotice(null);
      },
      onDismiss: () => setNotice(null),
    });
  };

  const duplicateStep = (id: string) => {
    const i = steps.findIndex((s) => s.id === id);
    const source = steps[i];
    if (!source) return;
    siteAt.current = null;
    const created = { ...source, id: crypto.randomUUID() };
    change((cur) => ({ ...cur, steps: insertAt(cur.steps, i + 1, created) }));
    setTab('steps');
    select(created.id);
  };

  const addStepAt = (index: number) => {
    siteAt.current = null;
    const created = newWebStep(
      steps
        .slice(0, index)
        .reverse()
        .find((s) => s.web) ?? undefined
    );
    change((cur) => ({ ...cur, steps: insertAt(cur.steps, index, created) }));
    setTab('steps');
    select(created.id);
    focusStepTitle(created.id);
  };

  const recordOnSite = (afterId: string | null): boolean => {
    if (playProtocol < RECORD_BAR_PROTOCOL) return false;
    const index = afterId ? steps.findIndex((s) => s.id === afterId) : -1;
    const near = steps
      .slice(0, index + 1)
      .reverse()
      .find((s) => s.web);
    const url =
      (near ? pageUrlOf([near as HubStep], 0) : null) ??
      startUrlOf(hubStepsOf(steps), set.webStartUrl);
    if (!url) return false;
    setOnSite(true);
    recordBatch.current = crypto.randomUUID();
    recordedIds.current = [];
    const nextWeb = steps.slice(index + 1).find((s) => s.web);
    const target = nextWeb?.id ?? 'end';
    if (playProtocol >= PLAY_TO_PROTOCOL && near && index >= 0) {
      const from = leaveFor(target, () => void recordOnSite(afterId));
      if (from === target) {
        recorder.record(url, index + 1, 'keep');
        setStatus(`Opening the site to record after step ${index + 1}.`);
        return true;
      }
      recorder.record(url, index + 1, 'play');
      void checker
        .playTo(
          latest.current,
          playProtocol,
          target,
          from && from !== 'end' ? from : undefined
        )
        .then((playing) => {
          if (!playing) recorder.record(url, index + 1);
        });
      setStatus(`Playing the tour up to step ${index + 1} on the site.`);
      return true;
    }
    leaveFor(target, () => void recordOnSite(afterId));
    recorder.record(url, index + 1);
    setStatus(
      index >= 0
        ? `Opening the site to record after step ${index + 1}.`
        : 'Opening the site to record.'
    );
    return true;
  };

  const recordFrom = (id: string) => {
    recordAfter.current = id;
    setRecordAt(id);
    setTab('steps');
    select(id);
    if (recordOnSite(id)) return;
    setViaPanel(true);
    if (recorder.link !== 'connected') recorder.connect();
  };

  const addMessage = (index: number) => {
    siteAt.current = null;
    const created = newMessageStep();
    change((cur) => ({ ...cur, steps: insertAt(cur.steps, index, created) }));
    setTab('steps');
    select(created.id);
    focusStepTitle(created.id);
  };

  const addStep = () => {
    const created = newWebStep(
      steps
        .slice(0, selectedIndex + 1)
        .reverse()
        .find((s) => s.web) ?? undefined
    );
    change((cur) => ({
      ...cur,
      steps: insertAfter(cur.steps, selected?.id ?? null, created),
    }));
    setTab('steps');
    select(created.id);
    focusStepTitle(created.id);
  };

  const record = () => {
    const after = selected?.id ?? null;
    const startAt = () => {
      recordAfter.current = after;
      setRecordAt(after);
      setTab('steps');
    };
    if (playProtocol >= RECORD_BAR_PROTOCOL) {
      if (siteRecording || panelRecording) {
        recorder.disconnect();
        setOnSite(false);
        setViaPanel(false);
        return;
      }
      startAt();
      if (recordOnSite(after)) return;
      setViaPanel(true);
      if (recorder.link !== 'connected') recorder.connect();
      return;
    }
    if (recorder.link === 'connected') {
      recorder.disconnect();
      return;
    }
    startAt();
    recorder.connect();
  };

  const savePicture = async (
    stepId: string,
    picture: WebTourPicture | undefined
  ) => {
    const cur = latest.current;
    await saveNow({
      ...cur,
      steps: cur.steps.map((st) => {
        if (st.id !== stepId || !st.web) return st;
        const { picture: _old, ...web } = st.web;
        return { ...st, web: picture ? { ...web, picture } : web };
      }),
    });
    setPictureSelected(false);
  };

  const afterStep = (stepId: string): string => {
    const all = latest.current.steps;
    const at = all.findIndex((s) => s.id === stepId);
    return all.slice(at + 1).find((s) => s.web)?.id ?? 'end';
  };

  const leaveFor = (target: string, again: () => void): string | null => {
    const from = playProtocol >= RESUME_PROTOCOL ? siteAt.current : null;
    siteAt.current = null;
    headedFor.current = target;
    askAgain.current = again;
    return from;
  };

  const goToSite = (step: WebStep, index: number, retake: boolean) => {
    const url = step.web ? pageUrlOf([step as HubStep], 0) : null;
    const verb = retake ? 'retake' : 'fix';
    if (playProtocol >= PAGE_BAR_PROTOCOL) {
      if (!url) {
        retaking.current.delete(step.id);
        setStatus("This step's page can't be opened. Set its Step page first.");
        return;
      }
      const site = { url, n: index + 1, retake };
      if (
        playProtocol >= PLAY_TO_PROTOCOL &&
        hubStepsOf(steps).findIndex((s) => s.id === step.id) > 0
      ) {
        const from = leaveFor(step.id, () => goToSite(step, index, retake));
        if (from === step.id) {
          recorder.repick(step.id, { ...site, keep: true });
          setStatus(`Opening the site to ${verb} step ${index + 1}.`);
          return;
        }
        recorder.repick(step.id, { ...site, play: true });
        void checker
          .playTo(latest.current, playProtocol, step.id, from ?? undefined)
          .then((playing) => {
            if (!playing) recorder.repick(step.id, site);
          });
        setStatus(`Playing the tour up to step ${index + 1} on the site.`);
        return;
      }
      leaveFor(step.id, () => goToSite(step, index, retake));
      recorder.repick(step.id, site);
      setStatus(`Opening the site to ${verb} step ${index + 1}.`);
      return;
    }
    recorder.repick(step.id);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    setStatus(
      `On the site, open the Spartboard extension and press Pick on this page to ${verb} step ${index + 1}.`
    );
  };

  const fixOnSite = (step: WebStep, index: number) =>
    goToSite(step, index, false);

  const retakeOnSite = (step: WebStep, index: number) => {
    retaking.current.add(step.id);
    goToSite(step, index, true);
  };

  const beginFix = useEffectEvent(() => {
    const index = steps.findIndex((s) => s.id === initialStepId);
    const step = steps[index];
    const result = step ? checkResults?.[step.id] : undefined;
    if (
      !step?.web ||
      (result !== 'none' && result !== 'ambiguous') ||
      fixes.has(step.id)
    )
      return;
    const url = pageUrlOf([step as HubStep], 0);
    if (!url) return;
    headedFor.current = step.id;
    recorder.repick(step.id, { url, n: index + 1, retake: false });
  });
  useEffect(() => {
    if (startFix && playProtocol >= PAGE_BAR_PROTOCOL) beginFix();
  }, [startFix, playProtocol]);

  const sendAfterPublish = async (setId: string) => {
    try {
      const res = await sendTourToFreshservice(setId, stepsLabels);
      if (res.kind === 'sent')
        setStatus('Published. FreshService article updated.');
    } catch (err) {
      logError('web tour freshservice', err, { setId });
      setStatus("Published. FreshService couldn't be updated.");
    }
  };

  const doPublish = async (toPublish: GuidedLearningSet) => {
    if (!uid) return;
    setCheck(null);
    setBusy(true);
    setStatus('');
    publishing.current = true;
    try {
      await saveNow(toPublish, false);
      await publishWebTour(
        toPublish.id,
        uid,
        (d) => assertPublishable(d, matcher),
        draft.historyPicturePaths()
      );
      setStatus('Published.');
      void draft.sweepAfterPublish();
      if (canFresh) void sendAfterPublish(toPublish.id);
    } catch (err) {
      logError('web tour publish', err, { setId: toPublish.id });
      setStatus("The tour couldn't be published.");
    } finally {
      publishing.current = false;
      setBusy(false);
    }
  };

  const publish = () => {
    const { set: scrubbed, hidden } = hideStudentData(latest.current, matcher);
    if (hidden.length > 0) change(() => scrubbed);
    if (!checkPasses(scrubbed)) {
      setStatus(
        'Student data was hidden in a step target. Check the tour again.'
      );
      return;
    }
    const askPictures = picturesNeedConfirm(scrubbed);
    if (hidden.length === 0 && !askPictures) {
      void doPublish(scrubbed);
      return;
    }
    setCheck({ hidden, askPictures });
  };

  const remove = async () => {
    const ok = await showConfirm(
      'This deletes the web tour, its pictures and its published copy.',
      { title: 'Delete web tour', variant: 'danger', confirmLabel: 'Delete' }
    );
    if (!ok) return;
    recorder.disconnect();
    draft.drop();
    try {
      await deleteWebTourDraft(set.id);
    } catch (err) {
      draft.undrop();
      logError('web tour delete', err, { setId: set.id });
      setStatus("The tour couldn't be deleted.");
      return;
    }
    onClose();
  };

  const duplicate = async () => {
    setStatus('Making a copy...');
    try {
      const saved = await draft.flush();
      const copy = await duplicateWebTourDraft(saved);
      recorder.disconnect();
      onOpen(copy);
    } catch (err) {
      logError('web tour duplicate', err, { setId: set.id });
      setStatus("The tour couldn't be copied.");
    }
  };

  const copy = async () => {
    if (publicLink.publicUrl) {
      if (
        await copyText(publicLink.publicUrl, (err) =>
          logError('web tour public link copy', err, { setId: set.id })
        )
      ) {
        setStatus('Public link copied.');
      }
      return;
    }
    if (await copyLink(set.id, set.title)) setStatus('Link copied.');
  };

  const copyForClaude = async (stepId?: string) => {
    let saved: GuidedLearningSet;
    try {
      saved = await draft.flush();
    } catch (err) {
      logError('web tour copy for Claude', err, { setId: set.id });
      setStatus("Couldn't save. Nothing was copied.");
      return;
    }
    setStatus(
      (await copyText(
        buildWebTourPrompt(saved, stepId, { dev: isDevProject() })
      ))
        ? 'Saved. Prompt copied for Claude.'
        : "Couldn't copy to the clipboard."
    );
  };

  const seed = webTourEditorDevSeed();
  const pub =
    seed?.publish ??
    (seed?.publishedSet
      ? tourPublishStatus(set, {
          set: seed.publishedSet,
          publishedAt: 1,
          publishedBy: null,
        })
      : published.loaded
        ? tourPublishStatus(set, live)
        : null);
  const canCheck = seed?.canCheck ?? extensionCanCheck;
  const canFix = seed?.canFix ?? extensionCanFix;
  const canSiteRecord = playProtocol >= RECORD_BAR_PROTOCOL;
  const hasLive =
    !!live ||
    (seed?.publish !== undefined
      ? seed.publish !== 'draft'
      : !!seed?.publishedSet);
  const checking = seed?.checking ?? checker.checking;
  const computed = tourMainAction({
    kind: 'web',
    stepCount: steps.length,
    stepsWithoutText: steps.filter(webStepNeedsText).length,
    publish: pub,
    checkNeeded: unchecked && !noTarget,
    checking,
    canCheck,
    other: notWeb
      ? 'A step has no website target'
      : noTarget
        ? 'A tour needs a step with a website target'
        : emptyMessage
          ? 'A message is empty'
          : null,
    busy: busy || writing.busy,
  });
  const main =
    computed.state === 'check' && !canCheck && !checking
      ? {
          ...computed,
          blocker: {
            kind: 'other' as const,
            label: 'Checking needs the Spartboard extension',
          },
        }
      : computed.state === 'check' && weakLeft && !checking
        ? {
            ...computed,
            blocker: {
              kind: 'other' as const,
              label: 'Confirm or fix each weak match',
            },
          }
        : computed;
  const firstProblem = steps.findIndex((step) => {
    const result = checkResults?.[step.id];
    return (
      result === 'none' ||
      result === 'ambiguous' ||
      (result === 'weak' && !confirmed.has(step.id))
    );
  });
  const nextStep =
    steps.length === 0
      ? ''
      : checking
        ? 'The check is running on the website.'
        : firstProblem >= 0
          ? `Step ${firstProblem + 1} needs fixing. Open it and press Fix on site.`
          : main.state === 'write'
            ? 'Some steps have no words yet. Press Write text.'
            : main.state === 'check'
              ? canCheck && !main.disabled
                ? 'Press Check tour to try every step on the website.'
                : ''
              : main.state === 'publish' && !main.disabled
                ? `Every step was found. Press ${pub === 'changed' ? 'Publish changes' : 'Publish'}.`
                : '';
  const mainAnchor =
    main.state === 'write'
      ? tourAttr('web-tour-editor.write-with-claude')
      : main.state === 'check'
        ? tourAttr('web-tour-editor.check')
        : tourAttr('web-tour-editor.publish');

  const menu: TourShellMenuItem[] = [
    {
      id: 'rewrite-all',
      label: 'Rewrite all with Claude',
      icon: RefreshCw,
      disabled: writing.busy || steps.length === 0,
      onSelect: () => void writing.run('all'),
      anchor: tourAttr('web-tour-editor.rewrite-all'),
    },
    ...(canCopyForClaude
      ? [
          {
            id: 'copy-for-claude' as const,
            label: 'Copy for Claude',
            icon: ClipboardCopy,
            onSelect: () => void copyForClaude(),
            anchor: tourAttr('web-tour-editor.copy-for-claude'),
          },
        ]
      : []),
    {
      id: 'copy-link',
      label: publicLink.publicUrl ? 'Copy public link' : 'Copy link',
      icon: Link2,
      onSelect: () => void copy(),
      anchor: tourAttr('web-tour-editor.copy-link'),
    },
    {
      id: 'duplicate',
      label: 'Duplicate',
      icon: Copy,
      onSelect: () => void duplicate(),
      anchor: tourAttr('web-tour-editor.duplicate'),
    },
    ...(canDelete
      ? [
          {
            id: 'delete' as const,
            label: 'Delete web tour',
            icon: Trash2,
            danger: true,
            onSelect: () => void remove(),
            anchor: tourAttr('web-tour-editor.delete'),
          },
        ]
      : []),
  ];

  const receiving = canSiteRecord
    ? siteRecording || panelRecording
    : recorder.link === 'connected';

  const adapter: TourShellAdapter = {
    kind: 'web',
    title: set.title,
    saveState: draft.saveState,
    publish: pub,
    publishing: busy,
    main,
    onMain: (state) => {
      if (state === 'write') {
        setTab('steps');
        const at = steps.findIndex(webStepNeedsText);
        if (at >= 0) select(steps[at].id);
        void writing.run('blanks');
      } else if (state === 'check') startCheck();
      else if (state === 'publish') publish();
    },
    onPlay: hasLive
      ? () => window.open(buildTourUrl(set.id), '_blank', 'noopener,noreferrer')
      : undefined,
    playHint: 'Play the published tour on the website',
    menu,
    menuFooter: publicLink.footer,
    statusNote: publicLink.statusNote,
    steps: steps.map((step, i) =>
      outlineStep(
        step,
        i,
        matcher,
        confirmed.has(step.id) || (isMessageStep(step) && checkResults)
          ? 'found'
          : checkResults?.[step.id],
        fixes.has(step.id)
      )
    ),
    selected: selectedIndex,
    highlighted: newSteps,
    onSelect: (i) => select(steps[i]?.id ?? null),
    onMove: moveStep,
    stepMenu: (stepId, index): TourShellStepMenuItem[] => [
      {
        id: 'duplicate',
        label: 'Duplicate',
        icon: Copy,
        onSelect: () => duplicateStep(stepId),
      },
      {
        id: 'add-before',
        label: 'Add step before',
        icon: ListStart,
        onSelect: () => addStepAt(index),
      },
      {
        id: 'add-after',
        label: 'Add step after',
        icon: ListEnd,
        onSelect: () => addStepAt(index + 1),
      },
      {
        id: 'record-from',
        label: 'Record from here',
        icon: Circle,
        onSelect: () => recordFrom(stepId),
      },
      ...(playProtocol >= PLAY_TO_PROTOCOL &&
      index > 0 &&
      canCheck &&
      steps.slice(index).some((s) => !!s.web)
        ? [
            {
              id: 'check-from',
              label: 'Check from here',
              icon: ScanSearch,
              disabled: checking || busy,
              onSelect: () => startCheck(stepId),
            },
          ]
        : []),
      {
        id: 'delete',
        label: 'Delete step',
        icon: Trash2,
        danger: true,
        onSelect: () => deleteStep(stepId),
      },
    ],
    notice,
    onCheck: () => startCheck(),
    checkDisabled:
      !canCheck || checking || busy || noTarget || steps.length === 0,
    checkHint: canCheck
      ? 'Check tour on the website'
      : 'Checking needs the Spartboard extension',
    renderCard: (stepId) => {
      const step = steps.find((s) => s.id === stepId);
      if (!step) return null;
      const index = steps.indexOf(step);
      if (isMessageStep(step))
        return (
          <WebMessageCard
            key={step.id}
            step={step}
            onChange={(s, field) => updateStep(step.id, s, field)}
            onDelete={() => deleteStep(step.id)}
          />
        );
      return (
        <WebStepCard
          key={step.id}
          step={step}
          matcher={matcher}
          canFix={canFix}
          fix={fixes.get(step.id) ?? null}
          result={checkResults?.[step.id] ?? null}
          confirmed={confirmed.has(step.id)}
          onConfirm={(on) => saveCheck((s) => acceptWeakMatch(s, step.id, on))}
          onChange={(s, field) => updateStep(step.id, s, field)}
          onDelete={() => deleteStep(step.id)}
          onFix={() => fixOnSite(step, index)}
          onUseFix={() => {
            const fix = fixes.get(step.id);
            if (!fix) return;
            if (fix.source === 'admin' && fix.picture)
              void applyRunFix(step.id, fix);
            else applyStepFix(step.id, fix);
          }}
          onDismissFix={() => {
            const fix = fixes.get(step.id);
            forgetOwnFix(step.id);
            if (fix) saveFixes((s) => dismissFix(s, step.id, fix));
          }}
        />
      );
    },
    rowAction: canCopyForClaude
      ? (stepId) => (
          // no-tour-anchor: per-step control repeats on every step
          <IconButton
            icon={<ClipboardCopy className="h-4 w-4" aria-hidden="true" />}
            label="Copy for Claude"
            variant="muted"
            size="xs"
            shape="rounded"
            className="mt-1.5"
            onClick={() => void copyForClaude(stepId)}
            data-testid="web-tour-step-copy-for-claude"
          />
        )
      : undefined,
    onAddStep: addStep,
    onAddMessage: addMessage,
    addMessageLabel: 'Add a message',
    onRecord: record,
    recordLabel: receiving
      ? 'Stop receiving steps'
      : steps.length > 0
        ? 'Record from here'
        : 'Record steps',
    recording: receiving,
    anchors: {
      main: mainAnchor,
      play: tourAttr('web-tour-editor.play'),
      menu: tourAttr('web-tour-editor.menu'),
      'add-step': tourAttr('web-tour-editor.add-step'),
      'add-message': tourAttr('web-tour-editor.add-message'),
      record: tourAttr('web-tour-editor.record'),
      check: tourAttr('web-tour-editor.check-again'),
    },
    undo: {
      onUndo: draft.undo,
      onRedo: draft.redo,
      canUndo: draft.canUndo,
      canRedo: draft.canRedo,
    },
  };

  const tools = useWebPictureTools({
    setId: set.id,
    step: selected,
    index: selectedIndex,
    savePicture,
    editPicture: (stepId, picture) =>
      change((cur) => ({
        ...cur,
        steps: cur.steps.map((st) =>
          st.id === stepId && st.web
            ? { ...st, web: { ...st.web, picture } }
            : st
        ),
      })),
    retake: retakeOnSite,
    canRetake: canFix,
    onStatus: setStatus,
    onToolOpened: () => setPictureSelected(false),
  });

  const recordIndex = recordAt ? steps.findIndex((s) => s.id === recordAt) : -1;
  const where =
    recordIndex >= 0 ? `after step ${recordIndex + 1}` : 'at the end';
  const notices = [
    siteRecording
      ? `Recording on the site. New steps go ${where}.`
      : recorder.link === 'connected'
        ? canSiteRecord && !panelRecording
          ? ''
          : `${LINK_COPY.connected} New steps go ${where}.`
        : LINK_COPY[recorder.link],
    matcher
      ? ''
      : "No class rosters are loaded, so student names can't be found automatically.",
  ].filter(Boolean);

  return (
    <PictureCache.Provider value={pictureCache}>
      <Modal
        isOpen
        onClose={onClose}
        variant="bare"
        fullscreen
        ariaLabel="Web tour"
        className="bg-slate-800"
      >
        <div data-testid="web-tour-editor" className="flex h-full min-h-0">
          <WebPictureStage
            step={selected}
            index={selectedIndex}
            total={steps.length}
            pictureSelected={pictureSelected}
            onSelectPicture={setPictureSelected}
            tools={tools.toolbar}
            editing={tools.editing}
          />
          <aside
            aria-label="Web tour editor"
            className="flex w-[360px] shrink-0 flex-col overflow-hidden border-l border-slate-900/10 bg-white xl:w-[400px]"
          >
            <TourShellHeader
              adapter={adapter}
              alert={
                draft.saveState === 'error' ? (
                  <p
                    role="alert"
                    className="flex items-start gap-1 text-xs font-semibold text-red-300"
                  >
                    <AlertTriangle
                      className="mt-px h-3.5 w-3.5 shrink-0"
                      aria-hidden="true"
                    />
                    Changes couldn&apos;t be saved. Check your connection.
                  </p>
                ) : null
              }
              chrome={
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close"
                  title="Close"
                  className={headerIconBtn}
                  {...tourFieldAttr('modal.close', 'web-tour', 'close')}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              }
            />
            <WebWritingStrip writing={writing} />
            {nextStep && (
              <p
                data-testid="web-tour-next-step"
                className="border-b border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600"
              >
                {nextStep}
              </p>
            )}
            {status && (
              <p
                role="status"
                data-testid="web-tour-status"
                className="border-b border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                {status}
              </p>
            )}
            {notices.map((note) => (
              <p
                key={note}
                role="note"
                className="border-b border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-900"
              >
                {note}
              </p>
            ))}
            <div className="border-b border-slate-200 bg-slate-50 px-2 py-1.5">
              <SegmentedControl
                ariaLabel="Tour sections"
                value={tab}
                onChange={setTab}
                options={[
                  {
                    value: 'steps' as const,
                    label: 'Steps',
                    anchor: tourAttr('web-tour-editor.tab-steps'),
                  },
                  {
                    value: 'settings' as const,
                    label: 'Settings',
                    anchor: tourAttr('web-tour-editor.tab-settings'),
                  },
                ]}
              />
            </div>
            {tab === 'settings' ? (
              <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-4 pt-3">
                <label className={cardLabel}>
                  Title
                  <input
                    className={cardInput}
                    value={set.title}
                    onChange={(e) => {
                      const title = e.target.value;
                      change((cur) => ({ ...cur, title }), 'title');
                    }}
                    {...tourAttr('web-tour-editor.title')}
                  />
                </label>
                <PageField
                  label="Start page"
                  title="The tour opens here. Leave blank to use the first step's page."
                  value={set.webStartUrl ?? ''}
                  placeholder={startUrlOf(hubStepsOf(set.steps)) ?? 'https://'}
                  onChange={(next) =>
                    change(
                      ({ webStartUrl: _old, ...cur }) =>
                        next ? { ...cur, webStartUrl: next } : cur,
                      'start-page'
                    )
                  }
                  testId="web-tour-start-page"
                  anchor={tourAttr('web-tour-editor.start-page')}
                />
                <WebTourGoalField set={set} change={(u) => change(u, 'goal')} />
              </div>
            ) : (
              <>
                <TourShellOutline adapter={adapter} />
                <TourShellOutlineFoot adapter={adapter} />
              </>
            )}
          </aside>
        </div>
      </Modal>
      {check && (
        <PublishCheck
          set={set}
          hidden={check.hidden}
          askPictures={check.askPictures}
          changed={changedPictureSteps(
            set,
            webTourEditorDevSeed()?.publishedSet ?? live?.set ?? null
          )}
          publicLinkOn={publicLink.status.kind === 'on'}
          onCancel={() => setCheck(null)}
          onBlur={() => {
            setCheck(null);
            const first = steps.find((s) => s.web?.picture);
            if (first) {
              select(first.id);
              tools.openFor(first.id, 'blur');
            }
          }}
          onPublish={() =>
            void doPublish(
              check.askPictures
                ? confirmPictures(latest.current, uid)
                : latest.current
            )
          }
        />
      )}
      {publicLink.dialog}
    </PictureCache.Provider>
  );
};

const outlineStep = (
  step: WebStep,
  index: number,
  matcher: ReturnType<typeof buildNameMatcher>,
  result: WebTourCheckResult | undefined,
  hasFix: boolean
): TourShellStep => {
  const label = step.label?.trim() ?? '';
  const target = webTargetLabel(step.web?.locator);
  const studentData = reviewEntries(step, matcher).some((e) =>
    e.hits.some(isHardHit)
  );
  if (isMessageStep(step)) {
    const empty = label.length === 0 && !step.text?.trim();
    return {
      id: step.id,
      title: label.length > 0 ? label : 'Message',
      titleIsFallback: label.length === 0,
      status: result ?? undefined,
      subtitle: studentData
        ? { text: 'Student data', tone: 'warn' }
        : empty
          ? { text: 'Needs text', tone: 'warn' }
          : { text: 'Message', tone: 'muted' },
    };
  }
  const neverPlays = showWhenProblem(step.web);
  const subtitle: TourShellStep['subtitle'] = !step.web
    ? { text: 'No website target', tone: 'error' }
    : studentData
      ? { text: 'Student data', tone: 'warn' }
      : hasFix
        ? { text: 'Suggested fix', tone: 'warn' }
        : result === 'none'
          ? { text: CHECK_LABEL.none, tone: 'error' }
          : result && result !== 'found'
            ? { text: CHECK_LABEL[result], tone: 'warn' }
            : neverPlays
              ? { text: neverPlays, tone: 'warn' }
              : webStepNeedsText(step)
                ? { text: 'Needs text', tone: 'warn' }
                : result !== 'found' && needsFixOnSite(step)
                  ? { text: 'Needs checking', tone: 'warn' }
                  : step.web.showWhen
                    ? {
                        text:
                          step.web.showWhen.kind === 'target'
                            ? 'Only if it appears'
                            : 'Only on a matching page',
                        tone: 'muted',
                      }
                    : label
                      ? { text: target, tone: 'muted' }
                      : null;
  return {
    id: step.id,
    title:
      label.length > 0 ? label : studentData ? `Step ${index + 1}` : target,
    titleIsFallback: label.length === 0,
    status: result ?? undefined,
    subtitle,
  };
};
