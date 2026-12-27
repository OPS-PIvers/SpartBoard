import { deleteField } from 'firebase/firestore';
import type { QuizResponse } from '@/types';
import {
  encodeResponseKeySegment,
  quizPinKeySegment,
} from '@/utils/quizResponseKey';

export class AttemptLimitReachedError extends Error {
  constructor() {
    super(
      "You've already submitted this quiz. Talk to your teacher if you need another attempt."
    );
    this.name = 'AttemptLimitReachedError';
  }
}

export class SessionEndedError extends Error {
  constructor() {
    super('This quiz session has already ended.');
    this.name = 'SessionEndedError';
  }
}

export function computeResponseKey(
  authUid: string,
  isAnonymous: boolean,
  pin: string,
  classPeriod: string | undefined
): string {
  if (!isAnonymous) return authUid;
  return `pin-${encodeResponseKeySegment(classPeriod)}-${encodeResponseKeySegment(pin)}`;
}

export function computeQuizResponseKey(
  authUid: string,
  isAnonymous: boolean,
  pin: string,
  classPeriod: string | undefined
): string {
  if (!isAnonymous) return authUid;
  return `pin-${encodeResponseKeySegment(classPeriod)}-${quizPinKeySegment(pin)}`;
}

export type ResponseDocKey = string & { readonly __brand: 'ResponseDocKey' };

export function getResponseDocKey(response: QuizResponse): ResponseDocKey {
  return (response._responseKey ?? response.studentUid) as ResponseDocKey;
}

export function retakeKeyStrip(
  r: Pick<
    QuizResponse,
    | 'grading'
    | 'countedChoices'
    | 'revealedAnswers'
    | 'revealedRubricExamples'
    | 'revealedExplanations'
    | 'revealedRubrics'
    | 'resultsOverride'
    | 'supportRun'
  >
): Record<string, ReturnType<typeof deleteField>> {
  const patch: Record<string, ReturnType<typeof deleteField>> = {};
  const override = r.resultsOverride as Record<string, unknown> | undefined;
  if (r.grading != null) patch.grading = deleteField();
  if (r.countedChoices != null) patch.countedChoices = deleteField();
  if (r.supportRun != null) patch.supportRun = deleteField();
  for (const f of [
    'revealedAnswers',
    'revealedRubricExamples',
    'revealedExplanations',
    'revealedRubrics',
  ] as const) {
    if (f in r) patch[f] = deleteField();
    if (override && f in override)
      patch[`resultsOverride.${f}`] = deleteField();
  }
  return patch;
}

export function overrideStrip(
  reopen: boolean,
  ownerUid: string | undefined,
  writerUid: string | undefined
): Record<string, ReturnType<typeof deleteField>> {
  if (reopen && ownerUid !== undefined && ownerUid === writerUid)
    return { resultsOverride: deleteField() };
  return {
    'resultsOverride.revealedAnswers': deleteField(),
    'resultsOverride.revealedRubricExamples': deleteField(),
    'resultsOverride.revealedExplanations': deleteField(),
    'resultsOverride.revealedRubrics': deleteField(),
  };
}
