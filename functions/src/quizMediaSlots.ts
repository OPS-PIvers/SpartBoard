import type { LocalGrade, ManualGrade, RawAnswer } from './plcAssessmentMath';
import { asRecord, asString, isFiniteNumber, isRecord } from './utils/guards';

export interface MediaArtifact {
  id?: string;
  kind?: string;
  slot?: string;
  part?: string;
  uploadState?: string;
}

export interface MediaGrade {
  pointsAwarded: number;
  excused?: true;
  commented?: true;
}

export interface MediaArchiveEntry {
  archiveStatus?: string;
  driveFileId?: string;
}

export interface ResponseMedia {
  grades: Record<string, MediaGrade>;
  archive: Record<string, MediaArchiveEntry>;
}

export interface MediaQuestion {
  id: string;
  points: number;
  recording?: boolean;
}

export interface MediaResponse {
  answers: readonly RawAnswer[];
  manualGrades?: Record<string, ManualGrade>;
  media?: ResponseMedia;
}

const addendumKey = (questionId: string): string => `${questionId}::addendum`;

const textField = <K extends string>(
  raw: Record<string, unknown>,
  key: K
): Partial<Record<K, string>> => {
  const value = asString(raw[key]);
  return (value ? { [key]: value } : {}) as Partial<Record<K, string>>;
};

export function parseMediaArtifact(raw: unknown): MediaArtifact {
  const r = asRecord(raw);
  return {
    ...textField(r, 'id'),
    ...textField(r, 'kind'),
    ...textField(r, 'slot'),
    ...textField(r, 'part'),
    ...textField(r, 'uploadState'),
  };
}

export function parseResponseMedia(
  grading: unknown,
  archiveRaw: unknown
): ResponseMedia {
  const grades: ResponseMedia['grades'] = {};
  for (const [key, value] of Object.entries(asRecord(grading))) {
    if (!isRecord(value)) continue;
    const excused = value.excused === true;
    if (!excused && !isFiniteNumber(value.pointsAwarded)) continue;
    grades[key] = {
      pointsAwarded: isFiniteNumber(value.pointsAwarded)
        ? value.pointsAwarded
        : 0,
      ...(excused ? { excused: true } : {}),
      ...(asString(value.overallComment).trim() ? { commented: true } : {}),
    };
  }
  const archive: ResponseMedia['archive'] = {};
  for (const [id, value] of Object.entries(asRecord(archiveRaw))) {
    const r = asRecord(value);
    archive[id] = {
      ...textField(r, 'archiveStatus'),
      ...textField(r, 'driveFileId'),
    };
  }
  return { grades, archive };
}

const DEAD_ARCHIVES = new Set(['failed', 'lost']);

function countsAsTake(
  artifact: MediaArtifact,
  entry: MediaArchiveEntry | undefined
): boolean {
  if (entry?.archiveStatus === 'archived' && entry.driveFileId) return true;
  if (artifact.uploadState !== 'failed') return true;
  return !!entry?.archiveStatus && !DEAD_ARCHIVES.has(entry.archiveStatus);
}

const slotOf = (artifact: MediaArtifact): string => artifact.slot ?? 'primary';

const isPicture = (artifact: MediaArtifact): boolean =>
  artifact.kind === 'whiteboard' && artifact.part !== 'log';

const gradedByHand = (artifact: MediaArtifact): boolean =>
  artifact.kind === 'audio' ||
  artifact.kind === 'video' ||
  isPicture(artifact) ||
  (artifact.kind === 'text' && slotOf(artifact) === 'addendum');

function slotsWithTakes(
  entries: readonly RawAnswer[],
  archive: ResponseMedia['archive']
): Set<string> {
  const slots = new Set<string>();
  for (const entry of entries) {
    if (entry.unresponded) continue;
    const artifacts = entry.artifacts ?? [];
    const picture = artifacts.find(isPicture);
    for (const artifact of artifacts) {
      const partOfPicture =
        !!picture &&
        artifact !== picture &&
        (artifact.kind === 'whiteboard' ||
          (artifact.kind === 'audio' && slotOf(artifact) === slotOf(picture)));
      if (
        !partOfPicture &&
        gradedByHand(artifact) &&
        countsAsTake(artifact, archive[artifact.id ?? ''])
      )
        slots.add(slotOf(artifact));
    }
  }
  return slots;
}

interface Slot {
  hasTake: boolean;
  unavailable: boolean;
  grade: MediaGrade | undefined;
}

function slotState({ hasTake, unavailable, grade }: Slot): LocalGrade['state'] {
  if (grade?.excused) return 'scored';
  if (!grade)
    return hasTake || unavailable ? 'awaiting-grade' : 'not-attempted';
  return unavailable && !grade.commented ? 'not-attempted' : 'scored';
}

const slotPoints = (slot: Slot, max: number): number =>
  !slot.grade || slot.grade.excused || slotState(slot) !== 'scored'
    ? 0
    : Math.max(0, Math.min(max, slot.grade.pointsAwarded));

export function applyMediaSlots(
  question: MediaQuestion,
  response: MediaResponse,
  base: LocalGrade
): LocalGrade {
  if (!question.recording) return base;
  const entries = response.answers.filter((a) => a.questionId === question.id);
  const takes = slotsWithTakes(entries, response.media?.archive ?? {});
  const gradeFor = (key: string): MediaGrade | undefined =>
    response.media?.grades[key] ?? response.manualGrades?.[key];
  const primary: Slot = {
    hasTake: takes.has('primary'),
    unavailable:
      !takes.has('primary') &&
      entries.some(
        (a) =>
          a.unresponded === 'device-gated' ||
          a.unresponded === 'capture-unavailable'
      ),
    grade: gradeFor(question.id),
  };
  const addendum: Slot = {
    hasTake: takes.has('addendum'),
    unavailable: false,
    grade: gradeFor(addendumKey(question.id)),
  };
  if (primary.grade?.excused)
    return {
      isCorrect: false,
      pointsEarned: 0,
      pointsMax: 0,
      state: 'scored',
      excused: true,
    };
  const primaryIsMedia = primary.hasTake || primary.unavailable;
  const hasAddendum = addendum.hasTake || !!addendum.grade;
  if (!primaryIsMedia && !hasAddendum) return base;

  const max = question.points;
  let points = primaryIsMedia ? slotPoints(primary, max) : base.pointsEarned;
  let state = base.state;
  if (primaryIsMedia) {
    const own = slotState(primary);
    state =
      own === 'scored' && base.state === 'awaiting-grade' ? base.state : own;
  }
  if (hasAddendum) {
    points += slotPoints(addendum, max);
    const own = slotState(addendum);
    if (own === 'awaiting-grade') state = own;
    else if (state === 'not-attempted') state = own;
  }
  const awaitsRecording =
    state === 'awaiting-grade' &&
    !(base.state === 'awaiting-grade' && (primary.grade || !primaryIsMedia));
  const earned = Math.max(0, Math.min(max, points));
  return {
    isCorrect: max > 0 && earned === max,
    pointsEarned: earned,
    pointsMax: max,
    state,
    ...(awaitsRecording ? { awaitsRecording: true } : {}),
  };
}
