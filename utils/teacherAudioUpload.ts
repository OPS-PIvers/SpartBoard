// A teacher uploads an audio file as a student's answer to an audio recording question.
import { doc, runTransaction, type Firestore } from 'firebase/firestore';
import type {
  ArtifactArchiveEntry,
  QuizQuestion,
  QuizResponse,
  QuizResponseAnswer,
  QuizSessionStatus,
  ResponseArtifact,
} from '@/types';

export const TEACHER_AUDIO_UPLOAD_FEATURE = 'quiz-teacher-audio-upload';

/** Matches the student playback cap (`MAX_PLAYBACK_BYTES` in the playback callable). */
export const MAX_TEACHER_AUDIO_BYTES = 4 * 1024 * 1024;

/** Audio types every supported browser plays; mirrored in `functions/src/getQuizArtifactPlaybackUrl.ts`. */
export const TEACHER_AUDIO_TYPES: Readonly<Record<string, string>> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
};

const EXTENSION_TYPES: Readonly<Record<string, string>> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  wav: 'audio/wav',
  webm: 'audio/webm',
  ogg: 'audio/ogg',
};

/** What the file picker accepts. */
export const TEACHER_AUDIO_ACCEPT = '.mp3,.m4a,.aac,.wav,.webm,.ogg,audio/*';

export type TeacherAudioFileProblem = 'type' | 'size' | 'empty';

/** The file's audio type, from its own type or its extension; null when it isn't one we play. */
export function teacherAudioMimeType(file: {
  name: string;
  type: string;
}): string | null {
  const type = file.type.toLowerCase().split(';')[0].trim();
  if (type && TEACHER_AUDIO_TYPES[type]) return type;
  const ext = file.name.toLowerCase().split('.').pop() ?? '';
  return EXTENSION_TYPES[ext] ?? null;
}

export function checkTeacherAudioFile(file: {
  name: string;
  type: string;
  size: number;
}): TeacherAudioFileProblem | null {
  if (!teacherAudioMimeType(file)) return 'type';
  if (file.size <= 0) return 'empty';
  if (file.size > MAX_TEACHER_AUDIO_BYTES) return 'size';
  return null;
}

/** Only an audio recording question takes an uploaded file; whiteboard takes need a drawing. */
export function questionTakesTeacherAudio(
  question: Pick<QuizQuestion, 'recording'> | undefined
): boolean {
  return !!question?.recording && question.recording.mode !== 'whiteboard';
}

/** A student still answering writes the whole answer list, so the upload waits until they submit or the quiz ends. */
export function responseTakesTeacherAudio(
  response: Pick<QuizResponse, 'status'>,
  sessionStatus: QuizSessionStatus | undefined
): boolean {
  return response.status === 'completed' || sessionStatus === 'ended';
}

export interface TeacherAudioTake {
  artifactId: string;
  driveFileId: string;
  mimeType: string;
  bytes: number;
  durationMs?: number;
  at: number;
}

/** An entry with nothing in it: a skipped or unavailable answer the upload replaces. */
function isEmptyEntry(entry: QuizResponseAnswer): boolean {
  return (
    !!entry.unresponded ||
    ((entry.artifacts?.length ?? 0) === 0 && !(entry.answer ?? '').trim())
  );
}

/** The answer list with the uploaded file added as the question's newest attempt. */
export function withTeacherAudioTake(
  answers: readonly QuizResponseAnswer[],
  questionId: string,
  take: TeacherAudioTake
): QuizResponseAnswer[] {
  const kept = answers.filter(
    (a) => a.questionId !== questionId || !isEmptyEntry(a)
  );
  const prior = kept.filter((a) => a.questionId === questionId);
  const takeIndex =
    prior.length > 0 ? Math.max(...prior.map((a) => a.takeIndex ?? 0)) + 1 : 0;
  const artifact: ResponseArtifact = {
    id: take.artifactId,
    slot: 'primary',
    kind: 'audio',
    mimeType: take.mimeType,
    bytes: take.bytes,
    ...(typeof take.durationMs === 'number' && Number.isFinite(take.durationMs)
      ? { durationMs: Math.round(take.durationMs) }
      : {}),
    uploadState: 'uploaded',
    teacherUpload: true,
  };
  return [
    ...kept,
    {
      questionId,
      answer: '',
      answeredAt: take.at,
      status: 'submitted',
      takeIndex,
      artifacts: [artifact],
    },
  ];
}

export function teacherAudioArchiveEntry(
  take: TeacherAudioTake
): ArtifactArchiveEntry {
  return {
    driveFileId: take.driveFileId,
    archiveStatus: 'archived',
    archivedAt: take.at,
  };
}

/** Records the uploaded file on the student's response; only the assigning teacher may write it. */
export async function saveTeacherAudioTake(
  db: Firestore,
  ref: { sessionsCollection: string; responsesCollection: string },
  sessionId: string,
  responseKey: string,
  questionId: string,
  take: TeacherAudioTake
): Promise<void> {
  const responseRef = doc(
    db,
    ref.sessionsCollection,
    sessionId,
    ref.responsesCollection,
    responseKey
  );
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(responseRef);
    if (!snap.exists()) throw new Error('response-missing');
    const data = snap.data() as Partial<QuizResponse>;
    tx.update(responseRef, {
      answers: withTeacherAudioTake(data.answers ?? [], questionId, take),
      [`artifactArchive.${take.artifactId}`]: teacherAudioArchiveEntry(take),
    });
  });
}

/** The Drive folder the server archive uses, so compliance deletes can reach the file. */
export function teacherAudioFolder(quizTitle: string | undefined): string {
  const cleaned = Array.from(quizTitle ?? '')
    .filter((ch) => ch.charCodeAt(0) >= 0x20 && !'\\/:*?"<>|'.includes(ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 60);
  return `Quiz Responses/${cleaned || 'Untitled Quiz'}`;
}

/** The file's length in ms: 0 when unknown, null when the browser can't play it. */
export function measureAudioDurationMs(blob: Blob): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio();
    const done = (ms: number | null) => {
      URL.revokeObjectURL(url);
      resolve(ms);
    };
    const timer = window.setTimeout(() => done(null), 10_000);
    audio.preload = 'metadata';
    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const s = audio.duration;
      done(Number.isFinite(s) && s > 0 ? s * 1000 : 0);
    };
    audio.onerror = () => {
      window.clearTimeout(timer);
      done(null);
    };
    audio.src = url;
  });
}
