import type { QuizSession } from '@/types';

export type ShownQuestionSession = Partial<
  Pick<
    QuizSession,
    | 'status'
    | 'sessionMode'
    | 'currentQuestionIndex'
    | 'publicQuestions'
    | 'bankSlots'
  >
>;

export interface ShownQuestionResponse {
  answers?: readonly ({ questionId?: unknown; unresponded?: unknown } | null)[];
}

const NONE: ReadonlySet<string> = new Set();

function reachedQuestionIds(
  responses: readonly ShownQuestionResponse[]
): Set<string> {
  const reached = new Set<string>();
  for (const r of responses)
    for (const a of r.answers ?? [])
      if (typeof a?.questionId === 'string' && a.unresponded !== 'abandoned')
        reached.add(a.questionId);
  return reached;
}

export function unshownQuestionIds(
  session: ShownQuestionSession | null | undefined,
  responses: readonly ShownQuestionResponse[]
): ReadonlySet<string> {
  if (!session || session.status !== 'ended') return NONE;
  const mode = session.sessionMode;
  if (mode !== 'teacher' && mode !== 'auto' && mode !== 'game') return NONE;
  if ((session.bankSlots?.length ?? 0) > 0) return NONE;
  const index = session.currentQuestionIndex;
  const questions = Array.isArray(session.publicQuestions)
    ? session.publicQuestions
    : [];
  if (typeof index !== 'number' || !Number.isFinite(index)) return NONE;
  if (index >= questions.length - 1) return NONE;
  const reached = reachedQuestionIds(responses);
  const ids = questions
    .slice(Math.max(0, Math.floor(index) + 1))
    .map((q) => (typeof q?.id === 'string' ? q.id : ''))
    .filter((id) => id.length > 0 && !reached.has(id));
  return ids.length > 0 ? new Set(ids) : NONE;
}
