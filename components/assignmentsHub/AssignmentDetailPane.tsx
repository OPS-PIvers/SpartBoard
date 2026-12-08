// AssignmentDetailPane — per-student status roster (M17 spec §5 D2). Fills the
// detail pane placeholder D1 left behind. Name resolution: teacher-side
// getPseudonymsForAssignmentV1 via useAssignmentPseudonymsMulti. Response
// matching: byStudentUid for quiz/VA/GL, byAssignmentPseudonym for mini-app
// only (useAssignmentPseudonyms.ts contract) — mini-app doesn't need a name
// map keyed by uid since its submissions ARE keyed by the resolved pseudonym.

import React, {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { languageDisplayLabel } from '@/utils/languageDisplayLabel';
import { newlyRequestedLocales } from '@/utils/quizTranslationAdvisory';
import { doc, getDoc, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import type { QuizReadAloudManifest } from '@/types';
import { useTranslation } from 'react-i18next';
import { Users, Lock, Users2 } from 'lucide-react';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { usePlcs } from '@/hooks/usePlcs';
import { SharePlcResultsModal } from '@/components/widgets/QuizWidget/components/SharePlcResultsModal';
import { useAssignmentPseudonymsMulti } from '@/hooks/useAssignmentPseudonyms';
import { useAssignmentRosterStatus } from '@/hooks/useAssignmentRosterStatus';
import {
  useAssignmentDetailActions,
  assignmentRowToTargetingValue,
} from '@/hooks/useAssignmentDetailActions';
import { resolveAssignmentTargets } from '@/utils/resolveAssignmentTargets';
import {
  buildAssignmentRosterRows,
  type AssignmentRosterRow,
} from '@/utils/buildAssignmentRosterRows';
import { AssignTargetingSection } from '@/components/common/library/AssignTargetingSection';
import type { AssignTargetingValue } from '@/utils/studentTargetRef';
import type { WorkKind } from '@/utils/gradebook/gradebookCore';
import {
  applyWindowEdit,
  storedResourceAvailability,
  closesBeforeOpens,
} from '@/utils/assignAvailability';
import { AssignmentStatusChip } from './AssignmentStatusChip';
import { tourAttr } from '@/config/tourAnchors';
import { StudentProgressLine } from '@/components/widgets/GuidedLearning/components/results/StudentProgressLine';
import type { StudentProgressSummary } from '@/components/widgets/GuidedLearning/utils/progress';
import {
  useGuidedLearningSessionShape,
  useGuidedLearningStudentProgress,
} from '@/hooks/useGuidedLearningStudentProgress';
import {
  QUIZ_CONTENT_COLLECTION,
  QUIZ_CONTENT_DOC,
} from '@/utils/quizSessionContent';
import type {
  QuizPlcActions,
  UnifiedAssignmentRow,
} from './useUnifiedAssignments';
import { StatusBadge } from '@/components/common/StatusBadge';

const SCHOOLOGY_PREFIX = 'schoology:';

const STATUS_ORDER = [
  'not-started',
  'in-progress',
  'submitted',
  'graded',
] as const;

interface GuidedProgress {
  byUid: ReadonlyMap<string, StudentProgressSummary> | null;
  playerV2: boolean;
  stepCount: number | null;
}

const RosterRow: React.FC<{
  row: AssignmentRosterRow;
  /** Guided Learning rows only, with the session read. */
  progress?: GuidedProgress;
}> = ({ row, progress }) => {
  const { t } = useTranslation();
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg hover:bg-slate-50">
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-700 truncate">
          {row.displayName}
        </p>
        {row.modifiedNote && (
          <p className="text-xs text-slate-400">{row.modifiedNote}</p>
        )}
        {progress?.byUid &&
          !row.skipped &&
          !row.removed &&
          !row.manual &&
          row.status !== 'not-started' && (
            <StudentProgressLine
              progress={progress.byUid.get(row.key)}
              playerV2={progress.playerV2}
              stepCount={progress.stepCount}
              className="text-xs text-slate-500"
            />
          )}
      </div>
      {row.skipped ? (
        <StatusBadge
          tone="warn"
          size="xs"
          uppercase={false}
          className="shrink-0"
        >
          {t('assignmentsHub.detail.skippedStatus', {
            defaultValue: 'Skipped',
          })}
        </StatusBadge>
      ) : row.removed ? (
        <span className="shrink-0 text-xs font-medium text-slate-400">
          {t('assignmentsHub.detail.removedStatus', {
            defaultValue: 'Removed — work retained',
          })}
        </span>
      ) : row.manual ? (
        <span className="shrink-0 text-xs text-slate-400">
          {t('assignmentsHub.detail.manualStatus', {
            defaultValue: 'PIN/manual — no SSO status',
          })}
        </span>
      ) : (
        <AssignmentStatusChip status={row.status ?? 'not-started'} />
      )}
    </div>
  );
};

/** Study rows, and GL or Mini App rows nothing closes, edit as a resource so no close is made up. */
function rowWorkKind(row: UnifiedAssignmentRow): WorkKind | undefined {
  if (row.kind === 'flashcards')
    return row.flashcardKind === 'study' ? 'resource' : undefined;
  if (row.kind !== 'guided-learning' && row.kind !== 'mini-app')
    return undefined;
  const openEnded =
    row.closeAt == null &&
    Object.values(row.periodAccess ?? {}).every((p) => p.closeAt == null);
  return openEnded ? 'resource' : undefined;
}

export const AssignmentDetailPane: React.FC<{
  row: UnifiedAssignmentRow;
  /** Quiz-only PLC results actions (D12); absent hides the controls. */
  quizPlcActions?: QuizPlcActions;
}> = ({ row, quizPlcActions }) => {
  const { t } = useTranslation();
  const { user, orgId, canAccessFeature } = useAuth();
  const { rosters, addToast } = useDashboard();
  const { saveEdit, closeNow } = useAssignmentDetailActions();
  const { plcs } = usePlcs();
  // Keyed by row id so a row switch can't carry the modal or busy state over.
  const [sharePlcRowId, setSharePlcRowId] = useState<string | null>(null);
  const [plcBusyRowId, setPlcBusyRowId] = useState<string | null>(null);
  const sharePlcOpen = sharePlcRowId === row.id;
  const plcBusy = plcBusyRowId === row.id;
  const setSharePlcOpen = (open: boolean) =>
    setSharePlcRowId(open ? row.id : null);
  const canSharePlc =
    row.kind === 'quiz' && !!quizPlcActions && plcs.length > 0;

  const handleStopSharingPlc = async () => {
    if (!quizPlcActions || !row.plc) return;
    const rowId = row.id;
    setPlcBusyRowId(rowId);
    try {
      await quizPlcActions.stopSharing(rowId);
      addToast(
        t('assignmentsHub.detail.stopSharingPlcDone', {
          defaultValue: 'No longer sharing results with {{plc}}.',
          plc: row.plc.name,
        }),
        'success'
      );
    } catch {
      addToast(
        t('assignmentsHub.detail.plcActionFailed', {
          defaultValue: 'Could not update PLC sharing. Try again.',
        }),
        'error'
      );
    } finally {
      setPlcBusyRowId((cur) => (cur === rowId ? null : cur));
    }
  };

  // Edit-in-place (M17 §5 D3). "Adjusting state while rendering" (CLAUDE.md)
  // resets the draft + closes the editor whenever the selected assignment
  // changes, instead of an effect that would cause a redundant extra render.
  const toDraft = (r: UnifiedAssignmentRow): AssignTargetingValue => ({
    ...assignmentRowToTargetingValue(r),
    availability: storedResourceAvailability(r, [], rowWorkKind(r)),
  });
  const [prevRowId, setPrevRowId] = useState(row.id);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<AssignTargetingValue>(() => toDraft(row));
  const [savingRowIds, setSavingRowIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const saving = savingRowIds.has(row.id);
  const markSaving = (id: string, on: boolean) =>
    setSavingRowIds((prev) => {
      if (prev.has(id) === on) return prev;
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const currentRowIdRef = useRef(row.id);
  const editTokenRef = useRef(0);
  useLayoutEffect(() => {
    currentRowIdRef.current = row.id;
    editTokenRef.current += 1;
  }, [row.id]);
  const openEditor = () => {
    // A wall's classes change through Assign; it has no student picks to edit.
    if (row.kind === 'activity-wall') return;
    editTokenRef.current += 1;
    setEditing(true);
  };
  const [saveError, setSaveError] = useState<string | null>(null);
  if (prevRowId !== row.id) {
    setPrevRowId(row.id);
    setEditing(false);
    setDraft(toDraft(row));
    setSaveError(null);
    setSharePlcRowId(null);
  }

  const handleSave = async () => {
    if (!user?.uid) return;
    const rowId = row.id;
    const editToken = editTokenRef.current;
    const isCurrent = () => currentRowIdRef.current === rowId;
    const isSameEdit = () => isCurrent() && editTokenRef.current === editToken;
    markSaving(rowId, true);
    setSaveError(null);
    try {
      const next = applyWindowEdit(
        draft,
        row,
        row.kind === 'quiz' || row.kind === 'writing',
        rowWorkKind(row)
      );
      const result = await saveEdit(row, user.uid, next, classContext);
      if (result.skipped.length > 0) {
        const base = t('assignmentsHub.detail.editSkipped', {
          defaultValue:
            '{{count}} student(s) could not be saved to this assignment.',
          count: result.skipped.length,
        });
        const message =
          result.skippedExclusions.length > 0
            ? `${base} ${t('assignTargeting.skippedExclusionToast', {
                count: result.skippedExclusions.length,
              })}`
            : base;
        if (isSameEdit()) setSaveError(message);
        else addToast(message, 'error');
      } else if (isSameEdit()) {
        setEditing(false);
      }
    } catch {
      const message = t('assignmentsHub.detail.editSaveFailed', {
        defaultValue: 'Could not save changes. Try again.',
      });
      if (isSameEdit()) setSaveError(message);
      else addToast(message, 'error');
    } finally {
      markSaving(rowId, false);
    }
  };

  const handleCloseNow = async () => {
    if (!user?.uid) return;
    const rowId = row.id;
    markSaving(rowId, true);
    try {
      await closeNow(row, user.uid, classContext);
    } catch {
      addToast(
        t('assignmentsHub.detail.editSaveFailed', {
          defaultValue: 'Could not save changes. Try again.',
        }),
        'error'
      );
    } finally {
      markSaving(rowId, false);
    }
  };

  // Schoology sections ride the session's `classIds` as `schoology:<contextId>`.
  const schoologyClassIds = useMemo(
    () => (row.classIds ?? []).filter((id) => id.startsWith(SCHOOLOGY_PREFIX)),
    [row.classIds]
  );

  // A section resolves to a SpartBoard class when a roster mirrors its contextId.
  const sections = useMemo(
    () =>
      schoologyClassIds.map((classId) => {
        const contextId = classId.slice(SCHOOLOGY_PREFIX.length);
        const linkedRoster = rosters.find((r) => r.ltiContextId === contextId);
        const title =
          row.classPeriodByClassId?.[classId] ??
          (schoologyClassIds.length === 1 ? row.periodNames?.[0] : undefined);
        return { classId, linkedRoster, title };
      }),
    [schoologyClassIds, rosters, row.classPeriodByClassId, row.periodNames]
  );

  const linkedSectionRosters = useMemo(
    () =>
      sections
        .map((s) => s.linkedRoster)
        .filter((r): r is (typeof rosters)[number] => r !== undefined),
    [sections]
  );

  // Union the linked rosters into the rosterIds path; identical to the plain
  // rosterIds result when no section resolves.
  const effectiveRosterIds = useMemo(() => {
    if (linkedSectionRosters.length === 0) return row.rosterIds;
    return Array.from(
      new Set([
        ...(row.rosterIds ?? []),
        ...linkedSectionRosters.map((r) => r.id),
      ])
    );
  }, [row.rosterIds, linkedSectionRosters]);

  const targeting = useMemo(
    () =>
      resolveAssignmentTargets(
        {
          rosterIds: effectiveRosterIds,
          periodNames: row.periodNames,
          targetMode: row.targetMode,
          targetStudents: row.targetStudents,
        },
        rosters
      ),
    [
      effectiveRosterIds,
      row.periodNames,
      row.targetMode,
      row.targetStudents,
      rosters,
    ]
  );

  const matchedRosters = useMemo(
    () => rosters.filter((r) => (effectiveRosterIds ?? []).includes(r.id)),
    [rosters, effectiveRosterIds]
  );

  // Only treat this as a class-mode edit when EVERY roster resolved. A roster
  // that failed to load would otherwise look like an empty class and wipe the
  // pointer docs the assignment already fanned out.
  const rostersFullyResolved =
    matchedRosters.length > 0 &&
    matchedRosters.length === (effectiveRosterIds ?? []).length;

  // eslint-disable-next-line react-hooks/preserve-manual-memoization -- existing deps kept to preserve callback identity
  const classContext = useMemo(
    () =>
      rostersFullyResolved
        ? {
            rosters: matchedRosters,
            selectedRosterIds: matchedRosters.map((r) => r.id),
          }
        : undefined,
    [matchedRosters, rostersFullyResolved]
  );

  const pseudonyms = useAssignmentPseudonymsMulti(
    row.sessionId,
    targeting.classIds,
    orgId,
    row.targetMode === 'students' ? row.targetStudents : undefined
  );

  const { statusByUid, totalQuestions, loading } = useAssignmentRosterStatus(
    row.kind,
    row.sessionId
  );

  const glProgressOn = row.kind === 'guided-learning';
  const glShape = useGuidedLearningSessionShape(row.sessionId, glProgressOn);
  const glProgressByUid = useGuidedLearningStudentProgress(
    row.sessionId,
    glProgressOn
  );
  const glProgress: GuidedProgress | undefined = glShape
    ? {
        byUid: glProgressByUid,
        playerV2: glShape.playerV2,
        stepCount: glShape.stepCount,
      }
    : undefined;

  const rosterRows = useMemo(
    () =>
      buildAssignmentRosterRows({
        kind: row.kind,
        targetMode: row.targetMode,
        targetStudents: row.targetStudents ?? [],
        matchedRosters,
        overridesBySourcedId: row.overridesBySourcedId,
        totalQuestions,
        pseudonyms,
        statusByUid,
        removedStudentRefs: row.removedStudentRefs,
        excludedTargets: row.excludedTargets,
        t,
      }),
    [
      row.kind,
      row.targetMode,
      row.targetStudents,
      matchedRosters,
      row.overridesBySourcedId,
      totalQuestions,
      pseudonyms,
      statusByUid,
      row.removedStudentRefs,
      row.excludedTargets,
      t,
    ]
  );

  const nameByKey = useMemo(() => {
    const map: Record<string, string> = {};
    for (const r of rosterRows) map[r.key] = r.displayName;
    return map;
  }, [rosterRows]);

  // Read-aloud manifest status (plan §6.1): only subscribed for quiz rows with the flag on.
  const readAloudAvailable =
    row.kind === 'quiz' && canAccessFeature('quiz-read-aloud');
  const [readAloudStatus, setReadAloudStatus] = useState<
    QuizReadAloudManifest['status'] | null
  >(null);
  // Locales the live session actually serves — the §10 advisory's baseline.
  const [servedLocales, setServedLocales] = useState<string[] | null>(null);
  // The next row's session starts blank instead of showing the last row's status.
  const [prevSessionId, setPrevSessionId] = useState(row.sessionId);
  if (prevSessionId !== row.sessionId) {
    setPrevSessionId(row.sessionId);
    setReadAloudStatus(null);
    setServedLocales(null);
  }
  const translationAvailable =
    row.kind === 'quiz' && canAccessFeature('quiz-translation');
  // Subscribed only when a flag needs it, so existing users open no new listener.
  const sessionWatchNeeded = readAloudAvailable || translationAvailable;
  useEffect(() => {
    if (!sessionWatchNeeded) return;
    let active = true;
    const localesOf = (questions: unknown): string[] => {
      const codes = new Set<string>();
      for (const q of (questions ?? []) as {
        localized?: Record<string, unknown>;
      }[])
        for (const code of Object.keys(q.localized ?? {})) codes.add(code);
      return [...codes];
    };
    const unsubscribe = onSnapshot(
      doc(db, 'quiz_sessions', row.sessionId),
      (snap) => {
        const data = snap.data();
        const manifest = data?.readAloud as QuizReadAloudManifest | undefined;
        setReadAloudStatus(manifest?.status ?? null);
        if (data?.questionsInContent !== true) {
          setServedLocales(localesOf(data?.publicQuestions));
          return;
        }
        // A per-period session keeps its questions in the content doc.
        getDoc(
          doc(
            db,
            'quiz_sessions',
            row.sessionId,
            QUIZ_CONTENT_COLLECTION,
            QUIZ_CONTENT_DOC
          )
        )
          .then((content) => {
            if (active)
              setServedLocales(localesOf(content.data()?.publicQuestions));
          })
          .catch(() => {
            if (active) setServedLocales(null);
          });
      },
      () => {
        setReadAloudStatus(null);
        setServedLocales(null);
      }
    );
    return () => {
      active = false;
      unsubscribe();
    };
  }, [sessionWatchNeeded, row.sessionId]);
  // A language this edit introduces that the live session does not serve (§10).
  const postPublishLocales = useMemo(
    () =>
      row.kind === 'quiz' && translationAvailable && servedLocales
        ? newlyRequestedLocales(servedLocales, draft.overridesByKey, nameByKey)
        : [],
    [
      row.kind,
      translationAvailable,
      servedLocales,
      draft.overridesByKey,
      nameByKey,
    ]
  );

  const readAloudLine = !readAloudAvailable
    ? null
    : readAloudStatus === 'preparing'
      ? t('quizReadAloud.preparing', 'Preparing read-aloud…')
      : readAloudStatus === 'partial' || readAloudStatus === 'failed'
        ? t('quizReadAloud.partial', 'Some audio will load on demand.')
        : null;

  const counts = useMemo(() => {
    const c: Record<string, number> = {
      'not-started': 0,
      'in-progress': 0,
      submitted: 0,
      graded: 0,
      manual: 0,
    };
    for (const r of rosterRows) {
      if (r.skipped || r.removed) continue;
      if (r.manual) c.manual += 1;
      else c[r.status ?? 'not-started'] += 1;
    }
    return c;
  }, [rosterRows]);

  // Hold the roster until names resolve so students don't flash as "Not started".
  if (loading || pseudonyms.loading) {
    return (
      <div className="w-full h-full p-4 space-y-2" aria-busy="true">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-10 rounded-lg bg-slate-100 animate-pulse" />
        ))}
      </div>
    );
  }

  const isEmptyRoster = rosterRows.length === 0;

  return (
    <div className="flex h-full w-full flex-col overflow-hidden">
      <div className="shrink-0 px-4 py-3 border-b border-slate-100">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-800 truncate">
            {row.title}
          </h3>
          {!editing && (
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={handleCloseNow}
                {...tourAttr('assignments-hub.close-now')}
                disabled={
                  // eslint-disable-next-line react-hooks/purity -- deliberately re-read on each render
                  saving || (row.closeAt != null && row.closeAt <= Date.now())
                }
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-brand-red-primary transition-colors disabled:opacity-40 disabled:hover:text-slate-500"
              >
                <Lock className="w-3 h-3" aria-hidden="true" />
                {t('assignmentsHub.detail.closeNow', {
                  defaultValue: 'Close now',
                })}
              </button>
              <button
                type="button"
                onClick={openEditor}
                {...tourAttr('assignments-hub.edit')}
                className="text-xs font-semibold text-brand-blue-dark hover:text-brand-blue-primary transition-colors"
              >
                {t('assignmentsHub.detail.edit', { defaultValue: 'Edit' })}
              </button>
            </div>
          )}
        </div>
        {row.kind === 'quiz' && (!!row.plc || canSharePlc) && (
          <div className="mt-1.5 flex items-center gap-2 text-xs">
            <Users2
              className="w-3.5 h-3.5 shrink-0 text-brand-blue-primary"
              aria-hidden="true"
            />
            {row.plc ? (
              <>
                <span className="text-slate-600 truncate">
                  {t('assignmentsHub.detail.sharingWithPlc', {
                    defaultValue: 'Sharing results with {{plc}}',
                    plc: row.plc.name,
                  })}
                </span>
                {quizPlcActions && (
                  <button
                    type="button"
                    onClick={() => void handleStopSharingPlc()}
                    {...tourAttr('assignments-hub.stop-plc')}
                    disabled={plcBusy}
                    className="shrink-0 font-semibold text-slate-500 hover:text-brand-red-primary transition-colors disabled:opacity-40"
                  >
                    {t('assignmentsHub.detail.stopSharingPlc', {
                      defaultValue: 'Stop sharing',
                    })}
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={() => setSharePlcOpen(true)}
                {...tourAttr('assignments-hub.plc-results')}
                className="font-semibold text-brand-blue-dark hover:text-brand-blue-primary transition-colors"
              >
                {t('assignmentsHub.detail.sharePlc', {
                  defaultValue: 'Share results with PLC…',
                })}
              </button>
            )}
          </div>
        )}
        {sharePlcOpen && quizPlcActions && (
          <SharePlcResultsModal
            plcs={plcs}
            assignment={{
              id: row.id,
              quizId: row.quizId ?? '',
              quizTitle: row.title,
              syncGroupId: row.syncGroupId,
            }}
            onClose={() => setSharePlcOpen(false)}
            onConfirm={async (plc, poolSyncGroupId) => {
              await quizPlcActions.share(row.id, { plc, poolSyncGroupId });
              addToast(
                t('assignmentsHub.detail.sharePlcDone', {
                  defaultValue: 'Results now pool with {{plc}}.',
                  plc: plc.name,
                }),
                'success'
              );
              setSharePlcOpen(false);
            }}
          />
        )}
        {sections.length > 0 && (
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            {sections.map((s) => (
              <span key={s.classId} className="text-xs text-slate-500">
                {s.linkedRoster?.name ??
                  s.title ??
                  t('assignmentsHub.detail.schoologySection', {
                    defaultValue: 'Schoology section',
                  })}
                {!s.linkedRoster && (
                  <span className="ml-1 text-slate-400">
                    {t('assignmentsHub.detail.sectionNotLinked', {
                      defaultValue: 'Not linked',
                    })}
                  </span>
                )}
              </span>
            ))}
          </div>
        )}
        {readAloudLine && (
          <p className="mt-1 text-xs text-slate-500">{readAloudLine}</p>
        )}
        {pseudonyms.error && (
          <p
            role="alert"
            className="mt-1 flex items-center gap-2 text-xs font-medium text-brand-red-primary"
          >
            {t('assignmentsHub.detail.namesFailed', {
              defaultValue: "Couldn't load student names.",
            })}
            <button
              type="button"
              onClick={pseudonyms.retry}
              {...tourAttr('assignments-hub.names-retry')}
              className="font-semibold text-brand-blue-dark hover:text-brand-blue-primary transition-colors"
            >
              {t('assignmentsHub.detail.namesRetry', {
                defaultValue: 'Retry',
              })}
            </button>
          </p>
        )}
        {!isEmptyRoster && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {STATUS_ORDER.map((status) => (
              <span
                key={status}
                className="inline-flex items-center gap-1 text-xs text-slate-500"
              >
                <AssignmentStatusChip status={status} />
                <span>{counts[status]}</span>
              </span>
            ))}
            {counts.manual > 0 && (
              <span className="text-xs text-slate-400">
                {t('assignmentsHub.detail.manualCount', {
                  defaultValue: '{{count}} manual',
                  count: counts.manual,
                })}
              </span>
            )}
          </div>
        )}
        {editing && row.kind !== 'activity-wall' && (
          <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-3">
            <AssignTargetingSection
              rosters={matchedRosters}
              selectedRosterIds={classContext?.selectedRosterIds ?? []}
              allowModifications={!!classContext}
              canPickClasses={false}
              useRosterDefaults={false}
              value={draft}
              onChange={setDraft}
              kind={row.kind}
              workKind={
                rowWorkKind(row)
                  ? { default: 'resource', locked: true }
                  : undefined
              }
              availabilityEachClass={false}
              readAloudAvailable={readAloudAvailable}
              speechToTextAvailable={canAccessFeature('speech-to-text')}
            />
            {!classContext && (
              <p className="text-xs text-slate-500">
                {t('assignmentsHub.detail.classNotResolved', {
                  defaultValue:
                    'This assignment is not linked to a class you can modify here, so only the schedule can be changed.',
                })}
              </p>
            )}
            {postPublishLocales.map((entry) => (
              <p
                key={entry.locale}
                role="status"
                className="text-xxs text-amber-700 bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1.5"
              >
                {t('quizTranslation.assign.advisory.missing', {
                  count: entry.names.length,
                  others: entry.names.length - 1,
                  name: entry.names[0],
                  language: languageDisplayLabel(entry.locale),
                })}
              </p>
            ))}
            {saveError && (
              <p className="text-xs font-medium text-brand-red-primary">
                {saveError}
              </p>
            )}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  editTokenRef.current += 1;
                  setEditing(false);
                  setDraft(toDraft(row));
                  setSaveError(null);
                }}
                disabled={saving}
                {...tourAttr('assignments-hub.edit-cancel')}
                className="text-xs font-medium text-slate-500 hover:text-slate-700 transition-colors disabled:opacity-40"
              >
                {t('assignmentsHub.detail.cancel', { defaultValue: 'Cancel' })}
              </button>
              <button
                type="button"
                onClick={handleSave}
                {...tourAttr('assignments-hub.save')}
                disabled={
                  saving ||
                  (!!draft.availability &&
                    closesBeforeOpens(draft.availability.all, [], undefined))
                }
                className="rounded-md bg-brand-blue-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-blue-dark transition-colors disabled:opacity-50"
              >
                {saving
                  ? t('assignmentsHub.detail.saving', {
                      defaultValue: 'Saving…',
                    })
                  : t('assignmentsHub.detail.save', { defaultValue: 'Save' })}
              </button>
            </div>
          </div>
        )}
      </div>
      <div className="flex-1 overflow-y-auto p-2">
        {isEmptyRoster
          ? !editing && (
              <div className="flex h-full flex-col items-center justify-center gap-3 px-6 py-10 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100">
                  <Users
                    className="h-6 w-6 text-slate-400"
                    aria-hidden="true"
                  />
                </div>
                <p className="max-w-xs text-sm text-slate-600">
                  {t('assignmentsHub.detail.emptyRoster', {
                    defaultValue:
                      'No students are targeted by this assignment yet.',
                  })}
                </p>
                <button
                  type="button"
                  onClick={openEditor}
                  {...tourAttr('assignments-hub.add-students')}
                  className="rounded-md bg-brand-blue-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-brand-blue-dark transition-colors"
                >
                  {t('assignmentsHub.detail.emptyRosterAddStudents', {
                    defaultValue: 'Add students',
                  })}
                </button>
              </div>
            )
          : rosterRows.map((r) => (
              <RosterRow key={r.key} row={r} progress={glProgress} />
            ))}
      </div>
    </div>
  );
};
