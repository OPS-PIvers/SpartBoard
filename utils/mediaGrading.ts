import {
  isFreeResponseType,
  type ArtifactArchiveEntry,
  type ArtifactSlot,
  type GradeResult,
  type QuizQuestion,
  type QuizResponseAnswer,
  type ResponseArtifact,
  type WrittenAnswerGrade,
} from '@/types';
import { NOT_CHOSEN } from '@/types';
import {
  artifactCountsAsTake,
  isArtifactPlayable,
  selectPlaybackTake,
} from '@/utils/responseArtifacts';

const SLOT_SEP = '::';

export function formatTimecode(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function gradingKey(questionId: string, slot: ArtifactSlot): string {
  return slot === 'primary' ? questionId : `${questionId}${SLOT_SEP}${slot}`;
}

export function parseGradingKey(key: string): {
  questionId: string;
  slot: ArtifactSlot;
} {
  const at = key.lastIndexOf(SLOT_SEP);
  if (at < 0) return { questionId: key, slot: 'primary' };
  const suffix = key.slice(at + SLOT_SEP.length);
  if (suffix !== 'addendum' && suffix !== 'primary') {
    return { questionId: key, slot: 'primary' };
  }
  return { questionId: key.slice(0, at), slot: suffix };
}

export function readSlotGrade(
  grading: Record<string, WrittenAnswerGrade> | undefined,
  questionId: string,
  slot: ArtifactSlot = 'primary'
): WrittenAnswerGrade | undefined {
  return grading?.[gradingKey(questionId, slot)];
}

export function scoringGradeFor(
  grading: Record<string, WrittenAnswerGrade> | undefined,
  question: Pick<QuizQuestion, 'id' | 'type'>
): WrittenAnswerGrade | undefined {
  const grade = readSlotGrade(grading, question.id);
  if (isFreeResponseType(question.type) || question.type === 'FIB')
    return grade;
  return grade?.override === true ? grade : undefined;
}

export function slotNeedsManualGrading(
  _question: Pick<QuizQuestion, 'type' | 'recording'> | undefined,
  artifact: Pick<ResponseArtifact, 'kind' | 'slot' | 'part'> | undefined
): boolean {
  if (!artifact) return false;
  if (artifact.kind === 'audio' || artifact.kind === 'video') return true;
  if (artifact.kind === 'whiteboard') return artifact.part !== 'log';
  if (artifact.kind === 'text') return artifact.slot === 'addendum';
  return false;
}

export function questionHasRecordingSlot(
  question: Pick<QuizQuestion, 'recording'> | undefined
): boolean {
  return !!question?.recording;
}

export interface TakeFile {
  artifact: ResponseArtifact;
  archive?: ArtifactArchiveEntry;
  playable: boolean;
}

export interface WhiteboardTakeFiles {
  picture: TakeFile;
  log?: TakeFile;
  audio?: TakeFile;
}

export interface MediaTake {
  takeIndex: number;
  displayIndex: number;
  answeredAt: number;
  artifact: ResponseArtifact;
  archive?: ArtifactArchiveEntry;
  playable: boolean;
  micState?: QuizResponseAnswer['micState'];
  whiteboard?: WhiteboardTakeFiles;
}

export type SlotUnavailableReason =
  'capture-unavailable' | 'device-gated' | 'no-response';

export interface MediaGradingSlot {
  questionId: string;
  slot: ArtifactSlot;
  key: string;
  takes: MediaTake[];
  captureUnavailable: boolean;
  unavailableReason?: SlotUnavailableReason;
  grade?: WrittenAnswerGrade;
}

export interface MediaGradingResponse {
  answers?: QuizResponseAnswer[];
  grading?: Record<string, WrittenAnswerGrade>;
  artifactArchive?: Record<string, ArtifactArchiveEntry>;
  servedQuestionIds?: string[];
  [NOT_CHOSEN]?: string[];
}

export function collectMediaSlots(
  question: Pick<QuizQuestion, 'id' | 'type' | 'recording'>,
  response: MediaGradingResponse
): MediaGradingSlot[] {
  if (!questionHasRecordingSlot(question)) return [];
  const entries = (response.answers ?? []).filter(
    (a) => a.questionId === question.id
  );
  const bySlot = new Map<ArtifactSlot, MediaTake[]>();
  for (const entry of entries) {
    if (entry.unresponded) continue;
    const artifacts = entry.artifacts ?? [];
    const file = (artifact: ResponseArtifact): TakeFile => {
      const archive = response.artifactArchive?.[artifact.id];
      return { artifact, archive, playable: isArtifactPlayable(archive) };
    };
    const push = (slot: ArtifactSlot, take: MediaTake) => {
      const list = bySlot.get(slot) ?? [];
      list.push(take);
      bySlot.set(slot, list);
    };
    const picture = artifacts.find(
      (a) => a.kind === 'whiteboard' && a.part !== 'log'
    );
    const pictureSlot = picture ? (picture.slot ?? 'primary') : undefined;
    const partOfWhiteboard = (a: ResponseArtifact) =>
      a.kind === 'whiteboard' ||
      (a.kind === 'audio' && (a.slot ?? 'primary') === pictureSlot);
    const lead = picture ? file(picture) : undefined;
    if (
      picture &&
      lead &&
      slotNeedsManualGrading(question, picture) &&
      artifactCountsAsTake(picture, lead.archive)
    ) {
      const sameSlot = (a: ResponseArtifact) =>
        (a.slot ?? 'primary') === pictureSlot;
      const log = artifacts.find(
        (a) => a.kind === 'whiteboard' && a.part === 'log' && sameSlot(a)
      );
      const audio = artifacts.find((a) => a.kind === 'audio' && sameSlot(a));
      push(picture.slot, {
        takeIndex: entry.takeIndex ?? 0,
        displayIndex: 0,
        answeredAt: entry.answeredAt ?? 0,
        artifact: picture,
        archive: lead.archive,
        playable: lead.playable,
        micState: entry.micState,
        whiteboard: {
          picture: lead,
          ...(log ? { log: file(log) } : {}),
          ...(audio ? { audio: file(audio) } : {}),
        },
      });
    }
    for (const artifact of artifacts) {
      if (picture && partOfWhiteboard(artifact)) continue;
      if (!slotNeedsManualGrading(question, artifact)) continue;
      const { archive, playable } = file(artifact);
      if (!artifactCountsAsTake(artifact, archive)) continue;
      push(artifact.slot, {
        takeIndex: entry.takeIndex ?? 0,
        displayIndex: 0,
        answeredAt: entry.answeredAt ?? 0,
        artifact,
        archive,
        playable,
        micState: entry.micState,
      });
    }
  }
  const unavailableReason: SlotUnavailableReason | undefined = entries.some(
    (a) => a.unresponded === 'device-gated'
  )
    ? 'device-gated'
    : entries.some((a) => a.unresponded === 'capture-unavailable')
      ? 'capture-unavailable'
      : undefined;

  const slots: ArtifactSlot[] = ['primary', 'addendum'];
  const out: MediaGradingSlot[] = [];
  for (const slot of slots) {
    const takes = (bySlot.get(slot) ?? []).sort(
      (a, b) => b.takeIndex - a.takeIndex || a.answeredAt - b.answeredAt
    );
    takes.forEach((take, i) => {
      take.displayIndex = takes.length - i;
    });
    const unavailable =
      slot === 'primary' && !!unavailableReason && !takes.length;
    const grade = readSlotGrade(response.grading, question.id, slot);
    if (!takes.length && !unavailable && !grade) continue;
    out.push({
      questionId: question.id,
      slot,
      key: gradingKey(question.id, slot),
      takes,
      captureUnavailable: unavailable,
      ...(unavailable ? { unavailableReason } : {}),
      grade,
    });
  }
  return out;
}

export function selectGradedTake(
  slot: MediaGradingSlot
): MediaTake | undefined {
  const pinned = slot.grade?.gradedTakeIndex;
  if (pinned != null) {
    const hit = slot.takes.find((t) => t.takeIndex === pinned);
    if (hit) return hit;
  }
  return slot.takes[0];
}

export function isSlotExcused(slot: MediaGradingSlot): boolean {
  return !!slot.grade?.excused;
}

export function resolveSlotState(
  slot: MediaGradingSlot,
  baseState?: GradeResult['state']
): GradeResult['state'] {
  if (isSlotExcused(slot)) return 'scored';
  const resolved = resolveSlotStateRaw(slot);
  if (resolved === 'scored' && baseState === 'awaiting-grade')
    return 'awaiting-grade';
  return resolved;
}

function resolveSlotStateRaw(slot: MediaGradingSlot): GradeResult['state'] {
  if (slot.captureUnavailable) {
    if (!slot.grade) return 'awaiting-grade';
    return slot.grade.overallComment?.trim() ? 'scored' : 'not-attempted';
  }
  if (slot.takes.length === 0) return slot.grade ? 'scored' : 'not-attempted';
  return slot.grade ? 'scored' : 'awaiting-grade';
}

function slotPoints(slot: MediaGradingSlot, maxPoints: number): number {
  if (isSlotExcused(slot)) return 0;
  if (resolveSlotState(slot) !== 'scored') return 0;
  return Math.max(0, Math.min(maxPoints, slot.grade?.pointsAwarded ?? 0));
}

export function isQuestionExcused(
  question: Pick<QuizQuestion, 'id' | 'type' | 'recording'>,
  response: MediaGradingResponse
): boolean {
  if (!questionHasRecordingSlot(question)) return false;
  const slots = collectMediaSlots(question, response);
  const primary = slots.find((s) => s.slot === 'primary');
  return !!primary && isSlotExcused(primary);
}

export function questionPointsFor(
  question: Pick<QuizQuestion, 'id' | 'type' | 'points' | 'recording'>,
  response: MediaGradingResponse
): number {
  const served = response.servedQuestionIds;
  if (served && served.length > 0 && !served.includes(question.id)) return 0;
  if (response[NOT_CHOSEN]?.includes(question.id)) return 0;
  return isQuestionExcused(question, response) ? 0 : (question.points ?? 1);
}

export function applyMediaSlots(
  question: Pick<QuizQuestion, 'id' | 'type' | 'points' | 'recording'>,
  response: MediaGradingResponse,
  base: GradeResult
): GradeResult {
  const slots = collectMediaSlots(question, response);
  if (slots.length === 0) return base;
  const max = question.points ?? 1;

  const primary = slots.find((s) => s.slot === 'primary');
  const addendum = slots.find((s) => s.slot === 'addendum');
  const primaryIsMedia =
    !!primary && (primary.takes.length > 0 || primary.captureUnavailable);

  if (primary && isSlotExcused(primary)) {
    return {
      isCorrect: false,
      pointsEarned: 0,
      pointsMax: 0,
      state: 'scored',
      excused: true,
    };
  }

  let points =
    primaryIsMedia && primary ? slotPoints(primary, max) : base.pointsEarned;
  let state: GradeResult['state'] =
    primaryIsMedia && primary
      ? resolveSlotState(primary, base.state)
      : base.state;

  if (addendum) {
    points += slotPoints(addendum, max);
    const addendumState = resolveSlotState(addendum);
    if (addendumState === 'awaiting-grade') state = 'awaiting-grade';
    else if (state === 'not-attempted' && addendumState === 'scored')
      state = 'scored';
  }

  const earned = Math.max(0, Math.min(max, points));
  return {
    isCorrect: max > 0 && earned === max,
    pointsEarned: earned,
    pointsMax: max,
    state,
  };
}

export function takeDurationMs(take: MediaTake | undefined): number {
  if (!take) return 0;
  return (
    take.whiteboard?.audio?.artifact.durationMs ??
    take.artifact.durationMs ??
    take.whiteboard?.log?.artifact.durationMs ??
    0
  );
}

export type TakeUnplayableReason =
  'archiving' | 'archive-failed' | 'lost' | 'deleted' | 'unknown';

export function takeUnplayableReason(
  take: MediaTake | undefined
): TakeUnplayableReason | null {
  if (!take) return 'unknown';
  if (take.playable) return null;
  const status = take.archive?.archiveStatus;
  if (!status || status === 'syncing' || status === 'archived')
    return 'archiving';
  if (status === 'lost') return 'lost';
  if (status === 'failed') return 'archive-failed';
  if (
    status === 'deleting' ||
    status === 'deleted' ||
    status === 'delete-failed'
  )
    return 'deleted';
  return 'unknown';
}

export function hasUngradedRecording(
  answers: readonly QuizResponseAnswer[],
  grading: Record<string, unknown> | undefined,
  questionIds: readonly string[],
  archive?: Record<string, ArtifactArchiveEntry>
): boolean {
  return questionIds.some((questionId) => {
    if (grading?.[gradingKey(questionId, 'primary')] != null) return false;
    const take = selectPlaybackTake(
      answers,
      questionId,
      'primary',
      undefined,
      archive
    );
    if (take) return true;
    return answers.some(
      (a) =>
        a.questionId === questionId &&
        !a.unresponded &&
        (a.artifacts ?? []).some(
          (x) =>
            x.kind === 'whiteboard' &&
            x.part !== 'log' &&
            (x.slot ?? 'primary') === 'primary' &&
            artifactCountsAsTake(x, archive?.[x.id])
        )
    );
  });
}
