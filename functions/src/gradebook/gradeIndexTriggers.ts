import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { stampModificationLevel } from '../quizModificationStamp';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import * as logger from 'firebase-functions/logger';
import * as admin from '../firebaseAdmin';
import '../functionsInit';
import { failUnlessStale } from '../retryBudget';
import { CLASSLINK_FUNCTION_TIMEOUT_SECONDS } from '../classlinkShared';
import {
  SESSION_COLLECTION,
  STUDENT_SUBCOLLECTION,
  applyDocWrite,
  docWriteMatters,
  drainDirtySessions,
  isGradeIndexEnabled,
  markSessionDirty,
  stableStringify,
} from './gradeIndex';
import {
  GRADEBOOK_COLUMNS,
  GRADEBOOK_MARKS,
  configPathFor,
  inRoster,
  loadUnopenedRow,
  parseMark,
  projectRow,
  projectSessionRow,
  removeFlagsOnScore,
  reprojectRows,
  rowsForClass,
  rowsForSession,
} from './gradeProjection';
import { GRADE_INDEX } from './gradeIndex';
import { isSessionRow, showsUnopened } from '../shared/gradebookCore';
import { legacyRowId, rowId } from './gradeRowMath';
import type { IndexRow, GradeKind } from './types';
import {
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
  STUDENT_PSEUDONYM_HMAC_SECRET,
} from '../secrets';
import {
  applyAttemptGradeWrite,
  applyAttemptWrite,
} from '../quizAttemptHistory';
import { productionDriveReader } from '../quizDriveKey';
import {
  GOOGLE_OAUTH_CLIENT_ID,
  GOOGLE_OAUTH_CLIENT_SECRET,
  GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
} from '../googleOAuth';
import {
  handleHeldAnswersKey,
  handleHeldAnswersResponse,
  PUBLISHED_KEY_DOC,
} from '../quizHeldAnswers';
import { stampTurnIn } from '../quizTurnIn';
import { handleResponseWrite as markPlcDirtyForResponse } from '../markPlcAssessmentDirty';
import { QUIZ_GRADES_COLLECTION } from '../quizGradeDocs';
import { RosterUnavailableError } from './rosterUnavailable';
import { migrateLegacyProjectOverrides } from '../projectGradeOverrides';
import {
  TRIGGER_OPTS,
  dataOf,
  guarded,
  type WriteEvent,
} from './gradeSessionTriggers';

const ROSTER_SECRETS = [
  CLASSLINK_CLIENT_ID,
  CLASSLINK_CLIENT_SECRET,
  CLASSLINK_TENANT_URL,
  STUDENT_PSEUDONYM_HMAC_SECRET,
];
const PROJECTION_OPTS = {
  ...TRIGGER_OPTS,
  secrets: ROSTER_SECRETS,
  timeoutSeconds: CLASSLINK_FUNCTION_TIMEOUT_SECONDS,
};
const FANOUT_OPTS = { ...PROJECTION_OPTS, timeoutSeconds: 540 };

export async function handleStudentDocWrite(
  kind: GradeKind,
  event: WriteEvent
): Promise<void> {
  const { sessionId, docId } = event.params;
  const write = {
    kind,
    sessionId,
    docId,
    before: dataOf(event.data?.before),
    after: dataOf(event.data?.after),
  };
  if (docWriteMatters(write)) {
    await guarded('student doc', { kind, sessionId, docId }, async () => {
      const db = admin.firestore();
      try {
        await applyDocWrite(db, write);
      } catch (err) {
        await markSessionDirty(db, kind, sessionId);
        throw err;
      }
    });
  }
  if (kind === 'projects')
    await failUnlessStale(event.time, async () => {
      await migrateLegacyProjectOverrides(
        admin.firestore(),
        sessionId,
        docId,
        write.after
      );
    });
}

const studentDocTrigger = (kind: GradeKind) =>
  onDocumentWritten(
    {
      ...TRIGGER_OPTS,
      ...(kind === 'projects'
        ? {
            secrets: ROSTER_SECRETS,
            retry: true,
            timeoutSeconds: CLASSLINK_FUNCTION_TIMEOUT_SECONDS,
          }
        : {}),
      document: `${SESSION_COLLECTION[kind]}/{sessionId}/${STUDENT_SUBCOLLECTION[kind]}/{docId}`,
    },
    (event) => handleStudentDocWrite(kind, event)
  );

async function recordQuizResponseWrite(event: WriteEvent): Promise<void> {
  const { sessionId, docId } = event.params;
  const parsed = event.time ? Date.parse(event.time) : NaN;
  const eventAt = Number.isFinite(parsed) ? parsed : Date.now();
  const before = dataOf(event.data?.before);
  let after = dataOf(event.data?.after);
  await failUnlessStale(event.time, async () => {
    after = await stampModificationLevel(
      admin.firestore(),
      sessionId,
      docId,
      after
    );
    after = await stampTurnIn(
      admin.firestore(),
      'quiz',
      sessionId,
      docId,
      before,
      after,
      eventAt
    );
  });
  const [attempt, index] = await Promise.allSettled([
    applyAttemptWrite(admin.firestore(), {
      sessionId,
      responseKey: docId,
      before,
      after,
      eventAt,
    }),
    handleStudentDocWrite('quiz', event),
  ]);
  await failUnlessStale(event.time, () => {
    if (attempt.status === 'rejected') throw attempt.reason;
    if (index.status === 'rejected') throw index.reason;
    return Promise.resolve();
  });
}

export async function handleQuizResponseWrite(
  event: WriteEvent
): Promise<void> {
  const { sessionId } = event.params;
  const plcMark = markPlcDirtyForResponse(
    admin.firestore(),
    sessionId,
    event.data
  ).catch((err: unknown) =>
    logger.error('gradeIndex: PLC mark failed', {
      sessionId,
      error: err instanceof Error ? err.message : String(err),
    })
  );
  try {
    const [recorded] = await Promise.allSettled([
      recordQuizResponseWrite(event),
    ]);
    const [held] = await Promise.allSettled([
      failUnlessStale(event.time, async () => {
        await handleHeldAnswersResponse(
          admin.firestore(),
          sessionId,
          event.params.docId,
          dataOf(event.data?.before),
          dataOf(event.data?.after)
        );
      }),
    ]);
    if (recorded.status === 'rejected') throw recorded.reason;
    if (held.status === 'rejected') throw held.reason;
  } finally {
    await plcMark;
  }
}

export const gradeIndexQuizResponse = onDocumentWritten(
  {
    ...TRIGGER_OPTS,
    retry: true,
    document: `${SESSION_COLLECTION.quiz}/{sessionId}/${STUDENT_SUBCOLLECTION.quiz}/{docId}`,
  },
  (event) => handleQuizResponseWrite(event)
);
async function handleGradeDocWrite(
  kind: 'quiz' | 'video-activity' | 'guided-learning',
  event: WriteEvent
): Promise<void> {
  const { sessionId, docId } = event.params;
  const before = dataOf(event.data?.before);
  const after = dataOf(event.data?.after);
  if (stableStringify(before) === stableStringify(after)) return;
  await guarded('grade doc', { kind, sessionId, docId }, async () => {
    const db = admin.firestore();
    const response = await db
      .collection(SESSION_COLLECTION[kind])
      .doc(sessionId)
      .collection(STUDENT_SUBCOLLECTION[kind])
      .doc(docId)
      .get();
    if (!response.exists) return;
    try {
      await applyDocWrite(db, {
        kind,
        sessionId,
        docId,
        before: undefined,
        after: response.data(),
      });
    } catch (err) {
      await markSessionDirty(db, kind, sessionId);
      throw err;
    }
  });
}

export const handleQuizGradeWrite = (event: WriteEvent): Promise<void> =>
  handleGradeDocWrite('quiz', event);

export const gradeIndexQuizGrade = onDocumentWritten(
  {
    ...TRIGGER_OPTS,
    document: `${SESSION_COLLECTION.quiz}/{sessionId}/${QUIZ_GRADES_COLLECTION}/{docId}`,
  },
  (event) => handleQuizGradeWrite(event)
);
export const gradeIndexVideoGrade = onDocumentWritten(
  {
    ...TRIGGER_OPTS,
    document: `${SESSION_COLLECTION['video-activity']}/{sessionId}/${QUIZ_GRADES_COLLECTION}/{docId}`,
  },
  (event) => handleGradeDocWrite('video-activity', event)
);
export const gradeIndexGuidedLearningGrade = onDocumentWritten(
  {
    ...TRIGGER_OPTS,
    document: `${SESSION_COLLECTION['guided-learning']}/{sessionId}/${QUIZ_GRADES_COLLECTION}/{docId}`,
  },
  (event) => handleGradeDocWrite('guided-learning', event)
);
export const quizAttemptGradeWrite = onDocumentWritten(
  {
    ...TRIGGER_OPTS,
    retry: true,
    timeoutSeconds: 120,
    secrets: [
      GOOGLE_OAUTH_CLIENT_ID,
      GOOGLE_OAUTH_CLIENT_SECRET,
      GOOGLE_OAUTH_REFRESH_TOKEN_KEY,
    ],
    document: `${SESSION_COLLECTION.quiz}/{sessionId}/${STUDENT_SUBCOLLECTION.quiz}/{docId}/attempts/{n}`,
  },
  (event) => {
    const { sessionId, docId, n } = (
      event as unknown as { params: Record<string, string> }
    ).params;
    const db = admin.firestore();
    return failUnlessStale((event as { time?: string }).time, () =>
      applyAttemptGradeWrite(
        db,
        {
          sessionId,
          responseKey: docId,
          n: Number(n),
          before: dataOf(event.data?.before),
          after: dataOf(event.data?.after),
        },
        productionDriveReader(db)
      )
    );
  }
);
export async function handleVideoResponseWrite(
  event: WriteEvent
): Promise<void> {
  const { sessionId, docId } = event.params;
  const parsed = event.time ? Date.parse(event.time) : NaN;
  await failUnlessStale(event.time, async () => {
    await stampTurnIn(
      admin.firestore(),
      'video-activity',
      sessionId,
      docId,
      dataOf(event.data?.before),
      dataOf(event.data?.after),
      Number.isFinite(parsed) ? parsed : Date.now()
    );
    await handleStudentDocWrite('video-activity', event);
  });
}

export const gradeIndexVideoResponse = onDocumentWritten(
  {
    ...TRIGGER_OPTS,
    retry: true,
    document: `${SESSION_COLLECTION['video-activity']}/{sessionId}/${STUDENT_SUBCOLLECTION['video-activity']}/{docId}`,
  },
  (event) => handleVideoResponseWrite(event)
);
export async function handleGuidedLearningResponseWrite(
  event: WriteEvent
): Promise<void> {
  const { sessionId, docId } = event.params;
  const parsed = event.time ? Date.parse(event.time) : NaN;
  await failUnlessStale(event.time, async () => {
    await stampTurnIn(
      admin.firestore(),
      'guided-learning',
      sessionId,
      docId,
      dataOf(event.data?.before),
      dataOf(event.data?.after),
      Number.isFinite(parsed) ? parsed : Date.now()
    );
    await handleStudentDocWrite('guided-learning', event);
  });
}

export const gradeIndexGuidedLearningResponse = onDocumentWritten(
  {
    ...TRIGGER_OPTS,
    retry: true,
    document: `${SESSION_COLLECTION['guided-learning']}/{sessionId}/${STUDENT_SUBCOLLECTION['guided-learning']}/{docId}`,
  },
  (event) => handleGuidedLearningResponseWrite(event)
);
export const gradeIndexFlashcardProgress = studentDocTrigger('flashcards');
export const gradeIndexProjectGrade = studentDocTrigger('projects');
export const gradeIndexMiniAppSubmission = studentDocTrigger('mini-app');
export const gradeIndexWallSubmission = studentDocTrigger('activity-wall');
export const gradeIndexWritingResponse = studentDocTrigger('writing');

export async function handleSideDocWrite(
  kind: GradeKind,
  sessionId: string,
  event: WriteEvent,
  fields: string[] | null,
  ownerUid?: string
): Promise<void> {
  const before = dataOf(event.data?.before);
  const after = dataOf(event.data?.after);
  if (
    fields &&
    before &&
    after &&
    fields.every(
      (f) => stableStringify(before[f]) === stableStringify(after[f])
    )
  )
    return;
  await guarded('side doc', { kind, sessionId }, async () => {
    const db = admin.firestore();
    if (ownerUid !== undefined) {
      const owner = await db
        .collection(SESSION_COLLECTION[kind])
        .doc(sessionId)
        .get();
      if (!owner.exists || owner.data()?.teacherUid !== ownerUid) return;
    }
    await markSessionDirty(db, kind, sessionId);
  });
}

export async function handleQuizKeyWrite(event: WriteEvent): Promise<void> {
  const { uid, assignmentId, keyDoc } = event.params;
  if (keyDoc !== PUBLISHED_KEY_DOC)
    return handleSideDocWrite('quiz', assignmentId, event, ['questions'], uid);
  if (!dataOf(event.data?.after)) return;
  await failUnlessStale(event.time, async () => {
    await handleHeldAnswersKey(admin.firestore(), uid, assignmentId);
  });
}

export const gradeIndexQuizKey = onDocumentWritten(
  {
    ...TRIGGER_OPTS,
    memory: '512MiB',
    retry: true,
    timeoutSeconds: 300,
    document: 'users/{uid}/quiz_assignments/{assignmentId}/key/{keyDoc}',
  },
  (event) => handleQuizKeyWrite(event)
);

export const gradeIndexQuizAssignment = onDocumentWritten(
  { ...TRIGGER_OPTS, document: 'users/{uid}/quiz_assignments/{assignmentId}' },
  (event) =>
    handleSideDocWrite(
      'quiz',
      event.params.assignmentId,
      event,
      [
        'questionSnapshot',
        'dueAtByRosterId',
        'overridesByStudentUid',
        'localizedFibAnswers',
        'lenientFibLocales',
        'servedLanguageByStudentUid',
        'paperCopyBatchIds',
      ],
      event.params.uid
    )
);

export const gradeIndexVideoKey = onDocumentWritten(
  {
    ...TRIGGER_OPTS,
    document: 'video_activity_sessions/{sessionId}/key/{keyDoc}',
  },
  (event) =>
    handleSideDocWrite('video-activity', event.params.sessionId, event, [
      'questions',
    ])
);

export const gradeIndexGuidedLearningAssignment = onDocumentWritten(
  {
    ...TRIGGER_OPTS,
    document: 'users/{uid}/guided_learning_assignments/{sessionId}',
  },
  (event) =>
    handleSideDocWrite(
      'guided-learning',
      event.params.sessionId,
      event,
      ['stepTargets', 'status'],
      event.params.uid
    )
);

export const gradeIndexProjectGroup = onDocumentWritten(
  { ...TRIGGER_OPTS, document: 'project_runs/{sessionId}/groups/{groupId}' },
  (event) =>
    handleSideDocWrite('projects', event.params.sessionId, event, [
      'memberUids',
      'classId',
    ])
);

const POINTER_KINDS = new Set<string>([
  'quiz',
  'video-activity',
  'guided-learning',
  'mini-app',
  'flashcards',
  'writing',
]);

export async function handlePointerWrite(event: WriteEvent): Promise<void> {
  const before = dataOf(event.data?.before);
  const after = dataOf(event.data?.after);
  const data = after ?? before ?? {};
  const kind = typeof data.kind === 'string' ? data.kind : '';
  const sessionId = typeof data.sessionId === 'string' ? data.sessionId : '';
  if (!POINTER_KINDS.has(kind) || !sessionId || sessionId.includes('/')) return;
  const watched = ['excluded', 'dueAt', 'closeAt', 'override', 'sessionId'];
  if (
    before &&
    after &&
    watched.every(
      (f) => stableStringify(before[f]) === stableStringify(after[f])
    )
  )
    return;
  await guarded('pointer', { sessionId }, () =>
    markSessionDirty(admin.firestore(), kind as GradeKind, sessionId)
  );
}

export const gradeIndexStudentPointer = onDocumentWritten(
  {
    ...TRIGGER_OPTS,
    document: 'student_assignments/{studentUid}/items/{assignmentId}',
  },
  (event) => handlePointerWrite(event)
);

export async function handleRowWrite(event: WriteEvent): Promise<void> {
  const before = dataOf(event.data?.before) as IndexRow | undefined;
  const after = dataOf(event.data?.after) as IndexRow | undefined;
  let unavailable = null as RosterUnavailableError | null;
  await guarded('projection', { rowId: event.params.rowId }, async () => {
    try {
      await projectRowWrite(event.params.rowId, after, before);
    } catch (err) {
      if (!(err instanceof RosterUnavailableError)) throw err;
      unavailable = err;
    }
  });
  const failure = unavailable;
  if (failure) await failUnlessStale(event.time, () => Promise.reject(failure));
}

async function unopenedInstead(
  db: admin.firestore.Firestore,
  removed: IndexRow
): Promise<IndexRow | null> {
  const markSnap = await db
    .collection(GRADEBOOK_MARKS)
    .doc(legacyRowId(removed.sessionId, removed.studentUid))
    .get();
  const mark = parseMark(markSnap.data());
  const row = await loadUnopenedRow(
    db,
    removed.sessionId,
    removed.studentUid,
    mark
  );
  return showsUnopened(row, mark, Date.now()) ? row : null;
}

async function projectRowWrite(
  rowIdParam: string,
  after: IndexRow | undefined,
  before: IndexRow | undefined
): Promise<void> {
  const db = admin.firestore();
  const written = after ?? before;
  if (written && isSessionRow(written)) {
    await projectSessionRow(db, after ?? null, before ?? null);
    return;
  }
  const replacementId = before
    ? rowId(before.kind || 'quiz', before.sessionId, before.studentUid)
    : '';
  if (!after && before && rowIdParam !== replacementId) {
    const replacement = await db
      .collection(GRADE_INDEX)
      .doc(replacementId)
      .get();
    if (replacement.exists) {
      await projectRow(db, replacement.data() as IndexRow, before);
      return;
    }
  }
  const row = after ?? before;
  if (!row) return;
  await projectRow(
    db,
    after ?? (await unopenedInstead(db, row)),
    before ?? null
  );
  await removeFlagsOnScore(
    db,
    legacyRowId(row.sessionId, row.studentUid),
    after ?? null,
    before ?? null
  );
}

export const gradeIndexProjection = onDocumentWritten(
  { ...PROJECTION_OPTS, retry: true, document: `${GRADE_INDEX}/{rowId}` },
  (event) => handleRowWrite(event)
);

export async function handleMarkWrite(event: WriteEvent): Promise<void> {
  const { markId } = event.params;
  await guarded('mark', { markId }, async () => {
    const db = admin.firestore();
    const mark = dataOf(event.data?.after) ?? dataOf(event.data?.before);
    const sessionId = typeof mark?.sessionId === 'string' ? mark.sessionId : '';
    const studentUid =
      typeof mark?.studentUid === 'string' ? mark.studentUid : '';
    if (!sessionId || !studentUid) return;
    const rows = await db
      .collection(GRADE_INDEX)
      .where('sessionId', '==', sessionId)
      .where('studentUid', '==', studentUid)
      .get();
    if (rows.docs.length > 0) {
      for (const row of rows.docs)
        await projectRow(db, row.data() as IndexRow, null);
      return;
    }
    const kind = String(mark?.kind);
    const current = parseMark(dataOf(event.data?.after));
    const unopened = await loadUnopenedRow(db, sessionId, studentUid, current);
    if (showsUnopened(unopened, current, Date.now()))
      await projectRow(db, unopened, null);
    else if (unopened) await projectRow(db, null, unopened);
    else if (Object.hasOwn(SESSION_COLLECTION, kind))
      await markSessionDirty(db, kind as GradeKind, sessionId);
  });
}

export const gradeIndexMark = onDocumentWritten(
  { ...PROJECTION_OPTS, document: `${GRADEBOOK_MARKS}/{markId}` },
  (event) => handleMarkWrite(event)
);

export async function handleColumnWrite(event: WriteEvent): Promise<void> {
  const { sessionId } = event.params;
  await guarded('column', { sessionId }, async () => {
    const db = admin.firestore();
    await reprojectRows(db, rowsForSession(db, sessionId));
  });
}

export const gradeIndexColumn = onDocumentWritten(
  { ...FANOUT_OPTS, document: `${GRADEBOOK_COLUMNS}/{sessionId}` },
  (event) => handleColumnWrite(event)
);

export async function handleClassSettingsWrite(
  event: WriteEvent
): Promise<void> {
  const { uid, rosterId } = event.params;
  const before = dataOf(event.data?.before);
  const after = dataOf(event.data?.after);
  if (
    before &&
    after &&
    stableStringify(before.configRef) === stableStringify(after.configRef) &&
    stableStringify(before.proficiency) === stableStringify(after.proficiency)
  )
    return;
  await guarded('class settings', { uid, rosterId }, async () => {
    const db = admin.firestore();
    await reprojectRows(
      db,
      rowsForClass(db, uid, rosterId),
      inRoster(rosterId)
    );
  });
}

export const gradeIndexClassSettings = onDocumentWritten(
  { ...FANOUT_OPTS, document: 'users/{uid}/gradebook_classes/{rosterId}' },
  (event) => handleClassSettingsWrite(event)
);

export async function handleConfigWrite(event: WriteEvent): Promise<void> {
  const { uid, configId } = event.params;
  await guarded('config', { uid, configId }, async () => {
    const db = admin.firestore();
    const target = `users/${uid}/gradebook_settings/${configId}`;
    const classes = await db
      .collection('users')
      .doc(uid)
      .collection('gradebook_classes')
      .get();
    for (const cls of classes.docs) {
      if (configPathFor(uid, cls.data().configRef) !== target) continue;
      await reprojectRows(db, rowsForClass(db, uid, cls.id), inRoster(cls.id));
    }
  });
}

export const gradeIndexConfig = onDocumentWritten(
  { ...FANOUT_OPTS, document: 'users/{uid}/gradebook_settings/{configId}' },
  (event) => handleConfigWrite(event)
);

export async function handleSharedConfigWrite(
  source: 'plc' | 'district',
  id: string
): Promise<void> {
  await guarded('shared config', { source, id }, async () => {
    const db = admin.firestore();
    const field = source === 'plc' ? 'configRef.plcId' : 'configRef.configId';
    const classes = await db
      .collectionGroup('gradebook_classes')
      .where('configRef.source', '==', source)
      .where(field, '==', id)
      .get();
    for (const cls of classes.docs) {
      const uid = cls.ref.parent.parent?.id;
      if (!uid) continue;
      await reprojectRows(db, rowsForClass(db, uid, cls.id), inRoster(cls.id));
    }
  });
}

export const gradeIndexPlcConfig = onDocumentWritten(
  { ...FANOUT_OPTS, document: 'plcs/{plcId}/meta/gradebookSettings' },
  (event) => handleSharedConfigWrite('plc', event.params.plcId)
);

export const gradeIndexDistrictConfig = onDocumentWritten(
  { ...FANOUT_OPTS, document: 'gradebook_district_configs/{configId}' },
  (event) => handleSharedConfigWrite('district', event.params.configId)
);

export async function runGradeIndexRecompute(
  db: admin.firestore.Firestore
): Promise<void> {
  if (!(await isGradeIndexEnabled(db))) return;
  const counts = await drainDirtySessions(db);
  if (counts.recomputed > 0 || counts.failed > 0)
    logger.info('gradeIndex: recompute run', counts);
}

export const gradeIndexRecompute = onSchedule(
  {
    schedule: '*/5 * * * *',
    timeZone: 'America/Chicago',
    memory: '512MiB',
    maxInstances: 1,
    timeoutSeconds: 540,
    secrets: ROSTER_SECRETS,
  },
  async () => {
    await runGradeIndexRecompute(admin.firestore());
  }
);
