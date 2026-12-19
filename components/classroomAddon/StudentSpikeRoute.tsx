import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { signInWithCustomToken } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { ClipboardList, ClipboardCheck, Video, ArrowRight } from 'lucide-react';
import { auth, db, functions } from '@/config/firebase';
import { normalizeQuizCode } from '@/utils/quizCode';
import { findQuizSessionsByCode } from '@/utils/quizJoinCodes';
import { ensureGis, requestAccessToken } from './gisOAuth';
import {
  AddonShell,
  AddonHeader,
  AddonCard,
  AddonButton,
  AddonStatus,
  AddonError,
} from './AddonShell';

const QuizStudentApp = lazy(() =>
  import('@/components/quiz/QuizStudentApp').then((m) => ({
    default: m.QuizStudentApp,
  }))
);

const VideoActivityStudentApp = lazy(() =>
  import('@/components/videoActivity/VideoActivityStudentApp').then((m) => ({
    default: m.VideoActivityStudentApp,
  }))
);

const FullPage: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="flex min-h-screen items-center justify-center bg-linear-to-b from-slate-900 via-slate-900 to-slate-950 font-sans text-slate-100">
    {children}
  </div>
);

const ADDON_STUDENT_SCOPES = [
  'openid',
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
  'https://www.googleapis.com/auth/classroom.addons.student',
].join(' ');

interface ClassroomAddonLoginResult {
  role: 'student' | 'teacher' | 'unknown';
  studentRole: boolean;
  customToken?: string;
  submissionId?: string;
  displayName?: string;
}

interface SessionInfo {
  uid: string;
  isAnonymous: boolean;
  studentRole: boolean;
  classIds: unknown;
}

export const ClassroomAddonStudentSpike: React.FC = () => {
  const params =
    typeof window === 'undefined'
      ? new URLSearchParams()
      : new URLSearchParams(window.location.search);
  const loginHint = params.get('login_hint') ?? undefined;
  const courseId = params.get('courseId') ?? '';
  const itemId = params.get('itemId') ?? '';
  const itemType = params.get('itemType') ?? 'courseWork';
  const attachmentId = params.get('attachmentId') ?? '';
  const kind = params.get('kind') ?? '';
  const code = params.get('code') ?? '';
  const sessionId = params.get('sessionId') ?? '';
  const isVideoActivity = kind === 'va' && sessionId !== '';

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [handshakeDone, setHandshakeDone] = useState(false);
  const [resultsReady, setResultsReady] = useState(false);
  const [studentName, setStudentName] = useState<string | null>(null);

  const append = useCallback((line: string) => {
    setStatusMsg(line);
  }, []);

  useEffect(() => {
    let active = true;
    const unsub = auth.onAuthStateChanged(async (user) => {
      if (!user) {
        if (active) setSession(null);
        return;
      }
      try {
        const token = await user.getIdTokenResult();
        if (!active) return;
        setSession({
          uid: user.uid,
          isAnonymous: user.isAnonymous,
          studentRole: token.claims.studentRole === true,
          classIds: token.claims.classIds,
        });
      } catch {
        if (!active) return;
        setSession({
          uid: user.uid,
          isAnonymous: user.isAnonymous,
          studentRole: false,
          classIds: undefined,
        });
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const studentUid = session?.studentRole ? session.uid : null;
  useEffect(() => {
    // Reset so the label recomputes cleanly when the session/code change.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- resets before the async results check
    setResultsReady(false);
    if (isVideoActivity || !code || !studentUid) return;
    let active = true;
    void (async () => {
      try {
        const matches = await findQuizSessionsByCode(normalizeQuizCode(code));
        if (!active || matches.length === 0) return;
        const sessDoc = matches[0];
        const published = (sessDoc.data.scoreVisibility ?? 'none') !== 'none';
        if (!published) return;
        const respSnap = await getDoc(
          doc(db, 'quiz_sessions', sessDoc.id, 'responses', studentUid)
        );
        if (!active) return;
        const completed =
          respSnap.exists() &&
          (respSnap.data().status as string | undefined) === 'completed';
        if (completed) setResultsReady(true);
      } catch {
        // Best-effort hint only — fall back to the default "Open quiz" label.
      }
    })();
    return () => {
      active = false;
    };
  }, [isVideoActivity, code, studentUid]);

  const runHandshake = useCallback(async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      if (!courseId || !itemId) {
        append(
          'Missing courseId/itemId in the URL — set them as query params.'
        );
        setErrorMsg(
          'This assignment is missing its Classroom context. Re-open it from ' +
            'the Classroom assignment.'
        );
        return;
      }
      append('Loading Google Identity Services…');
      await ensureGis();
      append('Opening OAuth popup…');
      const accessToken = await requestAccessToken(
        ADDON_STUDENT_SCOPES,
        loginHint
      );
      append('Got access token. Calling classroomAddonLoginV1…');

      const callable = httpsCallable<
        {
          accessToken: string;
          courseId: string;
          itemId: string;
          itemType: string;
          attachmentId: string;
        },
        ClassroomAddonLoginResult
      >(functions, 'classroomAddonLoginV1');
      const { data } = await callable({
        accessToken,
        courseId,
        itemId,
        itemType,
        attachmentId,
      });

      append(`Server says role=${data.role}, studentRole=${data.studentRole}.`);
      if (data.role !== 'student' || !data.customToken) {
        append(
          'Not a student launch — no token minted. (Expected for teachers.)'
        );
        return;
      }
      append(
        `submissionId=${data.submissionId}. Signing in with custom token…`
      );
      if (data.displayName) setStudentName(data.displayName);
      await signInWithCustomToken(auth, data.customToken);
      append('Signed in.');
      const vaPath = `/activity/${sessionId}`;
      if (
        isVideoActivity &&
        typeof window !== 'undefined' &&
        window.location.pathname !== vaPath
      ) {
        window.history.replaceState(
          null,
          '',
          `${vaPath}${window.location.search}`
        );
      }
      setHandshakeDone(true);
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
    itemType,
    attachmentId,
    loginHint,
    isVideoActivity,
    sessionId,
  ]);

  const handshakeReady = handshakeDone && session?.studentRole === true;

  if (handshakeReady && isVideoActivity) {
    return (
      <Suspense
        fallback={
          <FullPage>
            <p className="text-sm text-slate-400">Loading activity…</p>
          </FullPage>
        }
      >
        <VideoActivityStudentApp />
      </Suspense>
    );
  }

  if (code && handshakeReady) {
    return (
      <Suspense
        fallback={
          <FullPage>
            <p className="text-sm text-slate-400">Loading quiz…</p>
          </FullPage>
        }
      >
        {/* embedded: this runs inside Classroom's add-on iframe, so the results
            lockout must show an in-iframe message instead of redirecting to the
            standalone /my-assignments page. watermarkNameOverride identifies the
            otherwise-nameless studentRole session on the results watermark. */}
        <QuizStudentApp
          embedded
          watermarkNameOverride={studentName ?? undefined}
        />
      </Suspense>
    );
  }

  const hasRunner = isVideoActivity || code !== '';
  const RunnerIcon = isVideoActivity
    ? Video
    : resultsReady
      ? ClipboardCheck
      : ClipboardList;

  const startLabel = busy
    ? resultsReady
      ? 'Opening results…'
      : 'Opening…'
    : hasRunner
      ? resultsReady
        ? 'View results'
        : isVideoActivity
          ? 'Open activity'
          : 'Open quiz'
      : 'Sign in';

  return (
    <AddonShell maxWidthClassName="max-w-md">
      <AddonHeader
        icon={RunnerIcon}
        title={
          resultsReady
            ? 'Your quiz results'
            : isVideoActivity
              ? 'Your video activity'
              : 'Your quiz'
        }
        subtitle={
          resultsReady
            ? 'Your teacher published your results — open them below.'
            : 'Sign in with your school account to begin — this confirms who you are inside Classroom.'
        }
      />

      <AddonCard className="p-6">
        <div className="flex flex-col items-center gap-5 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-blue-lighter ring-1 ring-brand-blue-light/20">
            <RunnerIcon
              className="h-7 w-7 text-brand-blue-primary"
              aria-hidden="true"
            />
          </div>
          <p className="max-w-xs text-sm text-slate-500">
            {resultsReady
              ? 'Your results are ready. Open them to see your score.'
              : hasRunner
                ? 'When you’re ready, open your assignment below. Your progress saves automatically.'
                : 'Sign in below to continue.'}
          </p>
          <AddonButton
            onClick={() => void runHandshake()}
            loading={busy}
            className="w-full"
          >
            {startLabel}
            {!busy && hasRunner && (
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            )}
          </AddonButton>
        </div>
      </AddonCard>

      <div className="mt-4 space-y-2">
        <AddonError message={errorMsg} />
        {busy && <AddonStatus message={statusMsg} busy />}
      </div>
    </AddonShell>
  );
};

export default ClassroomAddonStudentSpike;
