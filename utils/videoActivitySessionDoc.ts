import { doc, type Firestore, type WriteBatch } from 'firebase/firestore';
import type {
  AssignmentAudience,
  AssignmentMode,
  VideoActivityData,
  VideoActivitySession,
  VideoActivitySessionMode,
  VideoActivitySessionOptions,
  VideoActivitySessionSettings,
} from '@/types';
import type { WorkKind } from '@/functions/src/shared/gradebookCore';
import {
  schoolProfileSessionField,
  withPageProtectionGate,
} from '@/utils/pageProtections';
import { tabAwaySessionFields } from '@/utils/tabAwayLimit';
import { audienceSessionFields } from '@/utils/staffAudience';
import { videoActivityPlayback } from '@/utils/videoActivityClip';
import { initialVideoActivityLiveState } from '@/utils/videoActivityLive';
import {
  splitVideoActivitySessionQuestions,
  VA_KEY_DOC_ID,
  VA_KEY_SUBCOLLECTION,
  type VideoActivitySessionKeyDoc,
} from '@/utils/videoActivityPublicQuestions';
import {
  videoActivityPlcSessionFields,
  type VideoActivityPlcLink,
} from '@/utils/plcVideoResults';
import {
  QUIZ_CONTENT_COLLECTION,
  QUIZ_CONTENT_DOC,
} from '@/utils/quizSessionContent';

export const VIDEO_ACTIVITY_SESSIONS_COLLECTION = 'video_activity_sessions';

export interface VideoActivitySessionWindow {
  openAt?: number | null;
  closeAt?: number | null;
  dueAt?: number | null;
  dueAtByClassId?: Record<string, number>;
  workKind?: WorkKind;
}

export interface VideoActivitySessionGates {
  tabAwayTimerOn: boolean;
  pageProtectionsOn: boolean;
  allowAnonymousJoin: boolean;
  schoolProfileOn?: boolean;
}

export interface BuildVideoActivitySessionDocInput {
  sessionId: string;
  activity: Pick<
    VideoActivityData,
    'id' | 'title' | 'youtubeUrl' | 'questions' | 'clip' | 'notes'
  >;
  teacherUid: string;
  assignmentName: string;
  settings: VideoActivitySessionSettings;
  sessionOptions?: VideoActivitySessionOptions;
  status: 'active' | 'ended';
  now: number;
  gates: VideoActivitySessionGates;
  mode?: AssignmentMode;
  sessionMode?: VideoActivitySessionMode;
  allowedPins?: string[];
  classIds?: string[];
  periodNames?: string[];
  rosterIds?: string[];
  classPeriodByClassId?: Record<string, string>;
  periodGate?: Pick<VideoActivitySession, 'accessMode' | 'periodAccess'>;
  audience?: AssignmentAudience;
  window?: VideoActivitySessionWindow;
  plcLink?: VideoActivityPlcLink;
}

export interface VideoActivitySessionDocs {
  session: VideoActivitySession;
  key: VideoActivitySessionKeyDoc;
  content?: { publicQuestions: VideoActivitySession['publicQuestions'] };
}

export function buildVideoActivitySessionDoc(
  input: BuildVideoActivitySessionDocInput
): VideoActivitySessionDocs {
  const {
    sessionId,
    activity,
    gates,
    periodGate,
    classIds = [],
    periodNames = [],
    rosterIds = [],
    classPeriodByClassId,
    window = {},
  } = input;
  const isLive = input.sessionMode === 'teacher';
  const settings: VideoActivitySessionSettings = isLive
    ? { autoPlay: false, requireCorrectAnswer: false, allowSkipping: true }
    : input.settings;
  const options: VideoActivitySessionOptions | undefined = isLive
    ? {
        ...input.sessionOptions,
        rewindOnIncorrectSeconds: 0,
        pointPenaltyOnIncorrect: 0,
        attemptLimit: 1,
      }
    : input.sessionOptions;
  const status: VideoActivitySession['status'] = isLive
    ? 'waiting'
    : input.status;

  const split = splitVideoActivitySessionQuestions(activity.questions);
  const inContent = !!periodGate?.periodAccess;
  const openAt = inContent ? null : (window.openAt ?? null);
  const closeAt = inContent ? null : (window.closeAt ?? null);
  const dueAt = window.dueAt ?? null;

  const session: VideoActivitySession = {
    id: sessionId,
    activityId: activity.id,
    activityTitle: activity.title,
    assignmentName: input.assignmentName,
    teacherUid: input.teacherUid,
    ...videoActivityPlcSessionFields(input.plcLink),
    youtubeUrl: activity.youtubeUrl,
    ...videoActivityPlayback(activity),
    ...split.sessionFields,
    ...(inContent
      ? {
          publicQuestions: [],
          questionsInContent: true,
          accessMode: periodGate?.accessMode,
          periodAccess: periodGate?.periodAccess,
        }
      : {}),
    settings,
    status,
    ...(isLive
      ? {
          sessionMode: 'teacher' as const,
          live: initialVideoActivityLiveState(input.now),
        }
      : {}),
    allowedPins: input.allowedPins ?? [],
    allowAnonymousJoin: gates.allowAnonymousJoin,
    createdAt: input.now,
    ...(status === 'ended' ? { endedAt: input.now } : {}),
    ...(classIds.length > 0 ? { classIds, classId: classIds[0] } : {}),
    ...(periodNames.length > 0 ? { periodNames } : {}),
    ...(rosterIds.length > 0 ? { rosterIds } : {}),
    ...(classPeriodByClassId && Object.keys(classPeriodByClassId).length > 0
      ? { classPeriodByClassId }
      : {}),
    sessionOptions: {
      ...withPageProtectionGate(gates.pageProtectionsOn, options ?? {}),
      ...tabAwaySessionFields(gates.tabAwayTimerOn, options ?? {}),
      ...schoolProfileSessionField(gates.schoolProfileOn === true),
      studentTabRules: true,
    },
    ...(openAt != null ? { openAt } : {}),
    ...(closeAt != null ? { closeAt } : {}),
    ...(dueAt != null ? { dueAt } : {}),
    ...(window.dueAtByClassId && Object.keys(window.dueAtByClassId).length > 0
      ? { dueAtByClassId: window.dueAtByClassId }
      : {}),
    ...(window.workKind ? { workKind: window.workKind } : {}),
    mode: input.mode ?? 'submissions',
    ...audienceSessionFields(input.audience),
  };

  return {
    session,
    key: split.key,
    ...(inContent
      ? {
          content: {
            publicQuestions: split.sessionFields.publicQuestions ?? [],
          },
        }
      : {}),
  };
}

export function setVideoActivitySessionDocs(
  batch: WriteBatch,
  db: Firestore,
  docs: VideoActivitySessionDocs,
  district: { orgId?: string } = {}
): void {
  const id = docs.session.id;
  batch.set(doc(db, VIDEO_ACTIVITY_SESSIONS_COLLECTION, id), {
    ...docs.session,
    ...district,
  });
  batch.set(
    doc(
      db,
      VIDEO_ACTIVITY_SESSIONS_COLLECTION,
      id,
      VA_KEY_SUBCOLLECTION,
      VA_KEY_DOC_ID
    ),
    docs.key
  );
  if (docs.content)
    batch.set(
      doc(
        db,
        VIDEO_ACTIVITY_SESSIONS_COLLECTION,
        id,
        QUIZ_CONTENT_COLLECTION,
        QUIZ_CONTENT_DOC
      ),
      docs.content
    );
}
