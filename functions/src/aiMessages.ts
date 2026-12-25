import { HttpsError } from 'firebase-functions/v2/https';
import { AiNotInPackageError } from './aiRouter';

const AI_FEATURE_NAMES: Record<string, string> = {
  'gemini-functions': 'AI',
  quiz: 'Quiz AI',
  'video-activity-ai': 'Video Activity AI',
  'video-activity-audio-transcription': 'Video Activity AI',
  'video-import-ai': 'Video import AI',
  'guided-learning-ai': 'Guided Learning AI',
  'mini-app-ai': 'Mini App AI',
  'drawing-ai': 'Drawing text recognition',
  'webcam-ai': 'Camera text recognition',
  ocr: 'Text recognition',
  'smart-poll': 'Poll AI',
  'dashboard-layout': 'Magic Layout',
  'instructional-routine': 'Instructional Routines AI',
  'flashcards-ai': 'Flashcards AI',
  'plc-goal-coach': 'Goal coach',
  'plc-meeting-ai-notes': 'AI meeting notes',
  'universal-import': 'AI import',
  'rubric-ai-import': 'Rubric AI import',
};

const aiFeatureName = (featureId: string): string =>
  AI_FEATURE_NAMES[featureId] ?? 'This AI feature';

export function aiAccessMessages(featureId: string) {
  const name = aiFeatureName(featureId);
  const nameMidSentence = name.replace(/^This/, 'this');
  const noAccess = `Your account doesn't have access to ${nameMidSentence}.`;
  return {
    disabled: `${name} is turned off by an administrator.`,
    adminOnly: `Only administrators can use ${nameMidSentence}.`,
    notBeta: noAccess,
    noAccess,
  };
}

export const aiLimitMessage = (featureId: string, limit: number): string =>
  `${aiFeatureName(featureId)} limit reached (${limit} per day). Try again tomorrow.`;

export function aiCallFailed(error: unknown, message: string): HttpsError {
  if (error instanceof HttpsError) return error;
  if (error instanceof AiNotInPackageError)
    return new HttpsError('permission-denied', error.message);
  return new HttpsError('internal', message);
}
