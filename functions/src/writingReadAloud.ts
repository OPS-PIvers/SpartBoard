import { HttpsError } from 'firebase-functions/v2/https';
import {
  loadSettings,
  parsePart,
  recordCacheHits,
  synthesizeTextChunks,
  type ReadAloudDeps,
  type SynthesizeQuizAudioResult,
} from './quizReadAloud';
import { stimulusReadAloudText } from './subLaunchSupports';
import { sessionIdOf } from './writingSessionId';
import {
  WRITING_RESPONSES,
  assertPeriodOpen,
  assertWindowOpen,
  loadStudentAccess,
  sessionRef,
  type WritingCaller,
} from './writingResponses';

export async function synthesizeWritingAudio(
  data: unknown,
  caller: WritingCaller | null,
  deps: ReadAloudDeps
): Promise<SynthesizeQuizAudioResult> {
  if (!caller?.student)
    throw new HttpsError('permission-denied', 'Student sign-in required.');
  const sid = sessionIdOf(data);
  const part = parsePart((data as { part?: unknown }).part);
  if (part.kind !== 'question' && part.kind !== 'stimulus')
    throw new HttpsError('invalid-argument', 'Unknown part.');
  const { session, pointer, classId } = await loadStudentAccess(
    deps.db,
    caller,
    sid
  );
  const override = (pointer.override ?? {}) as { readAloud?: unknown };
  if (override.readAloud !== true && session.readAloudAll !== true)
    throw new HttpsError(
      'permission-denied',
      'Read-aloud is not enabled for this assignment.'
    );
  if (session.status === 'ended')
    throw new HttpsError('failed-precondition', 'This assignment has ended.');
  assertWindowOpen(session, pointer, deps.now());
  if (session.periodAccess || session.pausedStudents) {
    const response = await sessionRef(deps.db, sid)
      .collection(WRITING_RESPONSES)
      .doc(caller.uid)
      .get();
    assertPeriodOpen(
      session,
      caller.uid,
      response.data()?.classId ?? classId,
      deps.now()
    );
  }
  const teacherUid =
    typeof session.teacherUid === 'string' ? session.teacherUid : '';
  if (!teacherUid)
    throw new HttpsError('failed-precondition', 'Session has no teacher.');
  if (!(await deps.isFeatureGranted(teacherUid)))
    throw new HttpsError(
      'permission-denied',
      'Read-aloud is not enabled for this account.'
    );
  const text =
    part.kind === 'question'
      ? session.prompt
      : stimulusReadAloudText(
          [{ stimulusIds: [part.stimulusId] }],
          session.stimuli
        )[part.stimulusId];
  const settings = await loadSettings(deps.db);
  const out = await synthesizeTextChunks(deps, {
    text: typeof text === 'string' ? text : '',
    language:
      typeof session.language === 'string' && session.language
        ? session.language
        : settings.defaultLanguage,
    teacherUid,
    settings,
  });
  await recordCacheHits(deps.db, out.hits, deps.now());
  return {
    path: out.paths[0],
    mimeType: 'audio/mpeg',
    chars: out.chars,
    cached: out.cached,
    chunks: out.paths,
  };
}
