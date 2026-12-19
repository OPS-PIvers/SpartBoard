import type { VideoActivityQuestion, VideoActivitySession } from '@/types';

export function normalizeVideoActivityQuestion(
  q: VideoActivityQuestion
): VideoActivityQuestion {
  return {
    ...q,
    type: q.type ?? 'MC',
    points: q.points ?? 1,
  };
}

export function normalizeVideoActivityQuestions(
  qs: VideoActivityQuestion[] | undefined
): VideoActivityQuestion[] {
  return (qs ?? []).map(normalizeVideoActivityQuestion);
}

export function normalizeVideoActivitySession(
  sessionId: string,
  data: Partial<VideoActivitySession>
): VideoActivitySession {
  const activityTitle = data.activityTitle ?? 'Video Activity';
  const createdAt = data.createdAt ?? Date.now();
  return {
    ...data,
    id: sessionId,
    activityId: data.activityId ?? '',
    activityTitle,
    assignmentName:
      data.assignmentName && data.assignmentName.trim().length > 0
        ? data.assignmentName
        : `${activityTitle} ${new Date(createdAt).toLocaleString()}`,
    teacherUid: data.teacherUid ?? '',
    youtubeUrl: data.youtubeUrl ?? '',
    questions: normalizeVideoActivityQuestions(data.questions),
    settings: {
      autoPlay: data.settings?.autoPlay ?? false,
      requireCorrectAnswer: data.settings?.requireCorrectAnswer ?? true,
      allowSkipping: data.settings?.allowSkipping ?? false,
    },
    status:
      data.status === 'ended' || data.status === 'waiting'
        ? data.status
        : 'active',
    allowedPins: data.allowedPins ?? [],
    createdAt,
    ...(typeof data.endedAt === 'number' ? { endedAt: data.endedAt } : {}),
    ...(typeof data.expiresAt === 'number'
      ? { expiresAt: data.expiresAt }
      : {}),
  };
}
