import type {
  ArtifactArchiveEntry,
  ArtifactArchiveStatus,
  QuizResponseAnswer,
  ResponseArtifact,
  ArtifactSlot,
} from '@/types';

export function isArtifactPlayable(
  entry: ArtifactArchiveEntry | undefined
): boolean {
  return entry?.archiveStatus === 'archived' && !!entry.driveFileId;
}

const DEAD_ARCHIVE_STATUSES = new Set<string>([
  'failed',
  'lost',
] satisfies ArtifactArchiveStatus[]);

export function artifactCountsAsTake(
  artifact: { uploadState?: string } | undefined,
  entry: { archiveStatus?: string; driveFileId?: string } | undefined
): boolean {
  if (!artifact) return false;
  if (entry?.archiveStatus === 'archived' && !!entry.driveFileId) return true;
  if (artifact.uploadState !== 'failed') return true;
  const status = entry?.archiveStatus;
  if (!status) return false;
  return !DEAD_ARCHIVE_STATUSES.has(status);
}

export type ArtifactPlaybackState =
  'playable' | 'archiving' | 'failed' | 'lost' | 'deleted';

export function resolveArtifactPlaybackState(
  entry: ArtifactArchiveEntry | undefined
): ArtifactPlaybackState {
  if (isArtifactPlayable(entry)) return 'playable';
  const status = entry?.archiveStatus;
  if (
    status === 'deleting' ||
    status === 'deleted' ||
    status === 'delete-failed'
  ) {
    return 'deleted';
  }
  if (status === 'lost') return 'lost';
  if (status === 'failed') return 'failed';
  return 'archiving';
}

export interface PlaybackTakeSelection {
  artifact: ResponseArtifact;
  takeIndex: number;
  displayIndex: number;
}

export function selectPlaybackTake(
  answers: readonly QuizResponseAnswer[],
  questionId: string,
  slot: ArtifactSlot = 'primary',
  gradedTakeIndex?: number,
  archive?: Record<string, ArtifactArchiveEntry>
): PlaybackTakeSelection | null {
  const candidates: PlaybackTakeSelection[] = [];
  for (const answer of answers) {
    if (answer.questionId !== questionId) continue;
    const artifact = (answer.artifacts ?? []).find(
      (a) => a.kind === 'audio' && (a.slot ?? 'primary') === slot
    );
    if (!artifact) continue;
    if (!artifactCountsAsTake(artifact, archive?.[artifact.id])) continue;
    candidates.push({
      artifact,
      takeIndex: answer.takeIndex ?? 0,
      displayIndex: 0,
    });
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.takeIndex - b.takeIndex);
  candidates.forEach((c, i) => {
    c.displayIndex = i + 1;
  });
  if (typeof gradedTakeIndex === 'number') {
    const pinned = candidates.find((c) => c.takeIndex === gradedTakeIndex);
    if (pinned) return pinned;
  }
  return candidates[candidates.length - 1];
}

export function responseHasArtifacts(data: unknown): boolean {
  const answers = (data as { answers?: unknown } | undefined)?.answers;
  if (!Array.isArray(answers)) return false;
  return answers.some((a) => {
    const artifacts = (a as { artifacts?: unknown } | undefined)?.artifacts;
    return Array.isArray(artifacts) && artifacts.length > 0;
  });
}

export interface WhiteboardTakeSelection {
  takeIndex: number;
  displayIndex: number;
  picture: ResponseArtifact;
  log?: ResponseArtifact;
  audio?: ResponseArtifact;
}

export function selectWhiteboardTake(
  answers: readonly QuizResponseAnswer[],
  questionId: string,
  slot: ArtifactSlot = 'primary',
  gradedTakeIndex?: number,
  archive?: Record<string, ArtifactArchiveEntry>
): WhiteboardTakeSelection | null {
  const candidates: WhiteboardTakeSelection[] = [];
  for (const answer of answers) {
    if (answer.questionId !== questionId) continue;
    const inSlot = (answer.artifacts ?? []).filter(
      (a) => (a.slot ?? 'primary') === slot
    );
    const picture = inSlot.find(
      (a) => a.kind === 'whiteboard' && a.part === 'picture'
    );
    if (!picture) continue;
    if (!artifactCountsAsTake(picture, archive?.[picture.id])) continue;
    candidates.push({
      takeIndex: answer.takeIndex ?? 0,
      displayIndex: 0,
      picture,
      log: inSlot.find((a) => a.kind === 'whiteboard' && a.part === 'log'),
      audio: inSlot.find((a) => a.kind === 'audio'),
    });
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.takeIndex - b.takeIndex);
  candidates.forEach((c, i) => {
    c.displayIndex = i + 1;
  });
  if (typeof gradedTakeIndex === 'number') {
    const pinned = candidates.find((c) => c.takeIndex === gradedTakeIndex);
    if (pinned) return pinned;
  }
  return candidates[candidates.length - 1];
}
