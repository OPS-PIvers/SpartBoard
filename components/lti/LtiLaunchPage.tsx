import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { signInWithCustomToken } from 'firebase/auth';
import { AlertTriangle, ExternalLink } from 'lucide-react';
import { auth } from '@/config/firebase';
import { ltiExchangeCallable } from './ltiExchangeCallable';
import { Spinner } from '@/components/common/Spinner';
import { PageLoader } from '@/components/common/PageLoader';

const QuizStudentApp = lazy(() =>
  import('@/components/quiz/QuizStudentApp').then((m) => ({
    default: m.QuizStudentApp,
  }))
);
const TeacherReview = lazy(() =>
  import('@/components/classroomAddon/TeacherReviewRoute').then((m) => ({
    default: m.ClassroomAddonTeacherReview,
  }))
);

interface LtiExchangeResult {
  role: 'student' | 'teacher' | 'unknown';
  messageType: string;
  isDeepLinking: boolean;
  contextId: string | null;
  contextTitle: string | null;
  resourceLinkId: string | null;
  deploymentId: string;
  name: string | null;
  email: string | null;
  studentRole: boolean;
  customToken?: string;
  custom?: Record<string, unknown> | null;
}

type Phase = 'working' | 'done' | 'error';

const NO_CODE_MESSAGE =
  'No launch code found. Open SpartBoard from inside Schoology.';

const LaunchLoading: React.FC = () => <PageLoader className="bg-slate-50" />;

export const LtiLaunchPage: React.FC = () => {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('lc') ?? '';
  const quizCode = params.get('code') ?? '';
  const [phase, setPhase] = useState<Phase>(code ? 'working' : 'error');
  const [result, setResult] = useState<LtiExchangeResult | null>(null);
  const [error, setError] = useState<string | null>(
    code ? null : NO_CODE_MESSAGE
  );
  const ranRef = useRef(false);

  useEffect(() => {
    if (!code || ranRef.current) return;
    ranRef.current = true;

    void (async () => {
      try {
        const exchange = ltiExchangeCallable<LtiExchangeResult>();
        const { data } = await exchange({ code });
        if (data.studentRole) {
          if (!data.customToken) {
            throw new Error('Student sign-in token missing from launch.');
          }
          await signInWithCustomToken(auth, data.customToken);
        }
        setResult(data);
        setPhase('done');
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Launch validation failed.');
        setPhase('error');
      }
    })();
  }, [code]);

  if (phase === 'done' && result?.studentRole && quizCode) {
    return (
      <Suspense fallback={<LaunchLoading />}>
        <QuizStudentApp
          embedded
          watermarkNameOverride={result.name ?? undefined}
        />
      </Suspense>
    );
  }

  const isTeacherRoute = window.location.pathname.startsWith('/lti/teacher');
  if (
    phase === 'done' &&
    result &&
    !result.studentRole &&
    !result.isDeepLinking &&
    isTeacherRoute
  ) {
    const custom = result.custom ?? {};
    const kind = typeof custom['kind'] === 'string' ? custom['kind'] : 'quiz';
    const attachedCode =
      typeof custom['quiz_code'] === 'string' ? custom['quiz_code'] : '';
    if (kind !== 'quiz' || attachedCode) {
      return (
        <Suspense fallback={<LaunchLoading />}>
          <TeacherReview kind={kind} code={attachedCode} platform="schoology" />
        </Suspense>
      );
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
      <div className="w-full max-w-md rounded-2xl bg-white p-8 shadow-xl ring-1 ring-slate-100">
        {phase === 'working' && (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <Spinner size="xl" tone="brand" />
            <p className="text-base font-medium text-slate-700">
              Validating your Schoology launch…
            </p>
          </div>
        )}

        {phase === 'error' && (
          <div className="flex flex-col items-center gap-3 py-4 text-center">
            <AlertTriangle className="h-10 w-10 text-brand-red-primary" />
            <p className="text-base font-semibold text-slate-800">
              Launch couldn’t be validated
            </p>
            <p className="text-sm text-slate-500">{error}</p>
          </div>
        )}

        {phase === 'done' && result && (
          <div className="flex flex-col items-center gap-3 py-4 text-center">
            <AlertTriangle className="h-10 w-10 text-amber-500" />
            <p className="text-base font-semibold text-slate-800">
              Nothing to show for this link
            </p>
            <p className="text-sm text-slate-500">
              {result.studentRole
                ? 'This assignment isn’t linked to a SpartBoard quiz. Ask your teacher to re-add it.'
                : 'This assignment isn’t linked to a SpartBoard quiz. Remove it and add it again from Schoology’s resource picker.'}
            </p>
            <a
              href="/"
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-brand-blue-primary hover:underline"
            >
              Open SpartBoard
              <ExternalLink className="h-4 w-4" aria-hidden />
            </a>
          </div>
        )}
      </div>
    </div>
  );
};

export default LtiLaunchPage;
