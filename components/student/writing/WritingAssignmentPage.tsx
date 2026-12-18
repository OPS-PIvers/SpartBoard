// `/writing/{sessionId}`: the student's Writing assignment, read live from the session and their own response.
import { writingSessionId } from '@/utils/publicPagePaths';
import React, { useEffect, useMemo, useState } from 'react';

import { doc, onSnapshot } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { useStudentAuth } from '@/context/useStudentAuth';
import { studentPeriodKeys } from '@/utils/periodAccess';
import { StudentPeriodPausedOverlay } from '@/components/student/StudentPeriodPausedOverlay';
import type { WritingAssignmentSession } from '@/types';
import { useStudentAssignmentPointer } from '@/hooks/useStudentAssignmentPointer';
import {
  useTabStrikePolicy,
  type TabStrikeRules,
} from '@/hooks/useTabStrikePolicy';
import { useWritingPiece } from '@/hooks/useWritingPiece';
import { dictationLanguages } from '@/utils/speechToText/languages';
import { PageProtectionGuards } from '@/components/common/PageProtectionGuards';
import { effectivePageProtections } from '@/utils/pageProtections';
import { deriveWritingView, writingClosed } from '@/utils/writingStudentView';
import { LiveViewNotice } from '@/components/quiz/LiveViewNotice';
import { syncServerTime } from '@/utils/serverTime';
import {
  WritingStudentShell,
  type WritingPeerTab,
} from './WritingStudentShell';
import { useWritingPeerReview } from '@/hooks/useWritingPeerReview';
import {
  PartnerFeedbackPanel,
  PartnerReviewPanel,
} from './peerReview/PeerReviewPanels';
import { StudentWritingRecordButton } from './StudentWritingRecord';
import { WritingReturnedFeedback } from './WritingReturnedFeedback';
import { PageLoader } from '@/components/common/PageLoader';

const SESSIONS = 'writing_assignment_sessions';

type View =
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'ready'; session: WritingAssignmentSession };

const NO_TAB_STRIKES: TabStrikeRules = { threshold: 'off', rule: null };

const goBack = () => {
  window.location.href = '/my-assignments';
};

/** The page clock, ticking each 30 s so a close or due date passing shows without a reload. */
function useMinuteClock(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

const WritingPiecePage: React.FC<{
  session: WritingAssignmentSession;
  studentUid: string;
  /** Signed in with a school account, not a PIN. */
  signedIn: boolean;
}> = ({ session, studentUid, signedIn }) => {
  const now = useMinuteClock();
  // Per-student accommodations live on the student's own pointer, never on the session (M17).
  const pointer = useStudentAssignmentPointer(studentUid, session.id, true, {
    sessionId: session.id,
    teacherUid: session.teacherUid,
    kind: 'writing',
  });
  const override = pointer?.override;
  const { classIds: claimClassIds } = useStudentAuth();
  // Most whole-class students have no pointer, so their class row comes from their sign-in classes.
  const classId =
    studentPeriodKeys(session, claimClassIds)[0] ?? pointer?.classId ?? null;
  const pointerFacts = {
    closeAt: pointer?.closeAt ?? null,
    dueAt: pointer?.dueAt ?? null,
    classId,
    letInUntil: session.studentAccess?.[studentUid] ?? null,
    letInFrom: session.studentAccessFrom?.[studentUid] ?? null,
  };
  const piece = useWritingPiece({
    sessionId: session.id,
    studentUid,
    allowPaste: session.allowPaste === true,
    closed: writingClosed(session, pointerFacts, now),
  });
  const view = deriveWritingView({
    session,
    response: piece.response,
    pointer: pointerFacts,
    tab: {
      myTabId: piece.myTabId,
      holding: piece.holding,
      claiming: piece.claiming,
      online: piece.online,
      dirty: piece.dirty,
      slow: piece.slow,
      refused: piece.refused,
      copyOk: piece.copyOk,
      turningIn: piece.turningIn,
      html: piece.html,
    },
    now,
  });
  const flushBeforeLeave = piece.flushBeforeLeave;
  const onDone = () => {
    void flushBeforeLeave().finally(goBack);
  };

  // Focus mode: fullscreen at the lock level and print blocking; the editor owns paste (D8).
  const protections = effectivePageProtections(session, override);
  const writing = view.mode === 'writing';
  // Time away from the tab goes into the summary (D9), once per return, past the exit log's cap too.
  const recordAway = piece.recordAway;
  // Writing has no warnings or auto-submit: exits are only timed.
  useTabStrikePolicy({
    rules: NO_TAB_STRIKES,
    warn: false,
    serverCount: 0,
    countStrike: () => Promise.resolve(0),
    submit: () => Promise.resolve(),
    enabled: writing,
    sessionActive: session.status === 'active',
    ready: true,
    serverExits: undefined,
    attempt: 0,
    getPosition: () => ({}),
    saveExits: undefined,
    onExitClosed: (_outcome, ms) => recordAway(ms),
    fullscreenRequired: protections.fullscreen && writing,
  });

  // Speech to text: only a student whose override grants it gets Dictate.
  const canDictate = override?.speechToText === true;
  const dictateLanguage = override?.language;
  const onDictationInsert = piece.onDictationInsert;
  // D15: the paid extras need a signed-in student; the pointer doc is keyed by the session id.
  const paidAssignmentId = pointer && signedIn ? session.id : null;
  const dictation = useMemo(
    () =>
      canDictate
        ? {
            languages: dictationLanguages(dictateLanguage),
            onInsert: onDictationInsert,
            ...(paidAssignmentId
              ? { paid: { assignmentId: paidAssignmentId } }
              : {}),
          }
        : undefined,
    [canDictate, dictateLanguage, onDictationInsert, paidAssignmentId]
  );

  // Peer review: a tab for the partner I review and one for notes on my writing.
  const [peerTab, setPeerTab] = useState<WritingPeerTab>('mine');
  const peer = useWritingPeerReview({
    sessionId: session.id,
    studentUid,
    peerReview: session.peerReview,
    partnerOpen: peerTab === 'partner',
  });
  const openNotes = peer.notes.filter((n) => n.status === 'open').length;
  const showFeedback = peer.notes.length > 0;
  const partnerName = peer.reviews ? peer.reviews.name || null : null;
  const shownTab: WritingPeerTab =
    (peerTab === 'partner' && !partnerName) ||
    (peerTab === 'feedback' && !showFeedback)
      ? 'mine'
      : peerTab;
  const applyPeerEdit = piece.applyPeerEdit;

  const response = piece.response;
  const readOnlyHtml = response?.html ?? '';
  return (
    <>
      <WritingStudentShell
        session={session}
        onDone={onDone}
        peer={{
          tab: shownTab,
          onTab: setPeerTab,
          feedbackCount: openNotes,
          showFeedback,
          partnerName,
          panel:
            shownTab === 'partner' ? (
              <PartnerReviewPanel
                partner={peer.partner}
                failed={peer.partnerError}
                access={peer.access}
                onAdd={peer.addMark}
                onDelete={peer.deleteMark}
              />
            ) : shownTab === 'feedback' ? (
              <PartnerFeedbackPanel
                html={writing ? piece.html : readOnlyHtml}
                notes={peer.notes}
                nameOf={peer.nameOf}
                canAccept={writing && view.editable}
                onAccept={applyPeerEdit}
                onClose={peer.closeNote}
              />
            ) : null,
        }}
        record={
          session.studentCanViewRecord === true && response ? (
            <StudentWritingRecordButton
              sessionId={session.id}
              studentUid={studentUid}
              facts={{
                summary: response.summary,
                logPurgedAt: response.logPurgedAt,
              }}
            />
          ) : undefined
        }
        liveNotice={
          writing && (
            <LiveViewNotice
              liveView={response?.liveView}
              language={session.language}
              subject="writing"
            />
          )
        }
        piece={{
          view,
          editorKey: writing
            ? `w-${piece.seed.key}`
            : `r-${view.mode}-${response?.saveCount ?? 0}`,
          editorHtml: writing ? piece.seed.html : readOnlyHtml,
          unsent: piece.unsent,
          notice: piece.notice,
          busy: piece.busy,
          contextMenuOff: override?.spellingHelp !== true,
          onStart: () => void piece.start(),
          onTurnIn: () => void piece.turnIn(),
          onTakeBack: () => void piece.takeBack(),
          onContinueHere: () => void piece.start(),
          onDismissUnsent: piece.dismissUnsent,
          onUnsentCopy: piece.onUnsentCopy,
          onEditorChange: piece.onEditorChange,
          dictation,
          allowInsert: piece.allowInsert,
          onEditorCopy: piece.onEditorCopy,
          bindEditor: piece.bindEditor,
          feedback: (
            <WritingReturnedFeedback
              sessionId={session.id}
              studentUid={studentUid}
              grading={session.grading}
              returnedAt={response?.returnedAt}
              resultsOverride={response?.resultsOverride}
            />
          ),
        }}
      />
      {writing && typeof session.pausedStudents?.[studentUid] === 'number' && (
        <div className="fixed inset-0 z-50">
          <StudentPeriodPausedOverlay alone />
        </div>
      )}
      {writing && (
        <PageProtectionGuards
          protections={{ ...protections, blockClipboard: false }}
        />
      )}
    </>
  );
};

export const WritingAssignmentPage: React.FC = () => {
  const { pseudonymUid, pinLogin } = useStudentAuth();
  const sessionId = writingSessionId(window.location.pathname);
  const [view, setView] = useState<View>({ kind: 'loading' });

  // Live view's watch and its faster saves are timed on the server's clock.
  useEffect(() => {
    syncServerTime(pseudonymUid);
  }, [pseudonymUid]);

  useEffect(() => {
    if (!sessionId) return;
    return onSnapshot(
      doc(db, SESSIONS, sessionId),
      (snap) =>
        setView(
          snap.exists()
            ? {
                kind: 'ready',
                session: {
                  ...(snap.data() as WritingAssignmentSession),
                  id: snap.id,
                },
              }
            : { kind: 'missing' }
        ),
      () => setView({ kind: 'missing' })
    );
  }, [sessionId]);

  if (!sessionId || view.kind === 'missing')
    return (
      <div className="flex h-screen h-dvh flex-col items-center justify-center gap-4 bg-slate-100 px-4 text-center text-slate-700">
        <p className="text-base font-bold">This assignment is not available.</p>
        {/* no-tour-anchor: student page */}
        <a
          href="/my-assignments"
          className="inline-flex min-h-[44px] items-center rounded-full bg-white px-5 text-sm font-bold text-slate-700 shadow-xs hover:bg-slate-50"
        >
          Back to my assignments
        </a>
      </div>
    );

  if (view.kind === 'loading' || !pseudonymUid)
    return <PageLoader className="bg-slate-100" />;

  return (
    <WritingPiecePage
      key={`${sessionId}:${pseudonymUid}`}
      session={view.session}
      studentUid={pseudonymUid}
      signedIn={!pinLogin}
    />
  );
};
