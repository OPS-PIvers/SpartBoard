import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';
import { getErrorCode } from '@/hooks/quizSession/joinHelpers';

const TRANSIENT_CODES: ReadonlySet<string | undefined> = new Set([
  'unavailable',
  'deadline-exceeded',
  'internal',
  'aborted',
]);

export async function quizPinLogin(join: {
  code: string;
  sessionId: string;
  pin: string;
  period?: string;
}) {
  const callable = httpsCallable<
    typeof join & { kind: 'quiz' },
    { matched: boolean; customToken?: string; reason?: string }
  >(functions, 'pinLoginV1');
  const callBridge = () => callable({ kind: 'quiz', ...join });
  try {
    return await callBridge();
  } catch (err) {
    const code = getErrorCode(err);
    if (!TRANSIENT_CODES.has(code)) throw err;
    console.warn(
      '[useQuizSession] pinLoginV1 bridge transient failure — retrying:',
      { code }
    );
    await new Promise((r) => setTimeout(r, 300));
    return callBridge();
  }
}
