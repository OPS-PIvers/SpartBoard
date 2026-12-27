import {
  isFreeResponseType,
  type QuizPublicQuestion,
  type QuizSession,
  type RecordingConfig,
  type ResponseArtifact,
  type WhiteboardArtifactPart,
} from '@/types';
import type { WhiteboardTake } from '@/hooks/useWhiteboardRecording';
import type { RecordingNoticeDrawing } from '@/components/quiz/recording/recordingNoticeDrawing';
import {
  isWhiteboardRecording,
  whiteboardUsesMic,
} from '@/config/quizRecordingDefaults';

type SessionGates = Pick<
  QuizSession,
  'mediaResponseEnabled' | 'whiteboardResponseEnabled'
>;

export function studentRecordingFor(
  question: Pick<QuizPublicQuestion, 'type' | 'recording'> | undefined,
  session: SessionGates
): RecordingConfig | undefined {
  if (session.mediaResponseEnabled !== true || !question) return undefined;
  if (!isFreeResponseType(question.type)) return undefined;
  const recording = question.recording;
  if (!recording) return undefined;
  if (
    isWhiteboardRecording(recording) &&
    session.whiteboardResponseEnabled !== true
  )
    return undefined;
  return recording;
}

export function noticeDrawingForSession(
  session: SessionGates,
  questions: readonly Pick<QuizPublicQuestion, 'type' | 'recording'>[]
): RecordingNoticeDrawing {
  let drawing = false;
  let voice = false;
  for (const q of questions) {
    const recording = studentRecordingFor(q, session);
    if (!recording) continue;
    if (isWhiteboardRecording(recording)) {
      drawing = true;
      if (whiteboardUsesMic(recording)) voice = true;
    } else {
      voice = true;
    }
  }
  if (!drawing) return null;
  return voice ? 'narrated' : 'draw-only';
}

export function sessionNeedsMic(
  session: SessionGates,
  questions: readonly Pick<QuizPublicQuestion, 'type' | 'recording'>[]
): boolean {
  return questions.some((q) => {
    const recording = studentRecordingFor(q, session);
    if (!recording) return false;
    return !isWhiteboardRecording(recording) || whiteboardUsesMic(recording);
  });
}

export function buildWhiteboardTakeArtifacts(
  take: WhiteboardTake,
  storagePathFor: (artifactId: string, mimeType: string) => string,
  newId: (part: 'audio' | 'picture' | 'log') => string = (part) =>
    take.takeId ? `${take.takeId}-${part}` : crypto.randomUUID()
): { artifact: ResponseArtifact; blob: Blob }[] {
  const make = (
    blob: Blob,
    mimeType: string,
    durationMs: number,
    part?: WhiteboardArtifactPart
  ) => {
    const id = newId(part ?? 'audio');
    const artifact: ResponseArtifact = {
      id,
      slot: 'primary',
      kind: part ? 'whiteboard' : 'audio',
      ...(part ? { part } : {}),
      storagePath: storagePathFor(id, mimeType),
      mimeType,
      bytes: blob.size,
      durationMs,
      uploadState: 'pending',
    };
    return { artifact, blob };
  };
  return [
    make(take.picture, 'image/png', take.durationMs, 'picture'),
    make(take.log, 'application/json', take.durationMs, 'log'),
    ...(take.audio
      ? [make(take.audio.blob, take.audio.mimeType, take.durationMs)]
      : []),
  ];
}

export type { WhiteboardTake };
