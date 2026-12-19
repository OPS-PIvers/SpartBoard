import type { ArtifactArchiveEntry, ResponseArtifact } from '@/types';
import type { TakeUrlResolver } from '@/utils/quizMediaPlayback';

export const paperPrivateKey = (responseKey: string, questionId: string) =>
  `${responseKey}::${questionId}`;

export interface PaperCropRequest {
  sessionId: string;
  responseKey: string;
  questionId: string;
  artifact: ResponseArtifact | null;
  archive?: ArtifactArchiveEntry;
  scan?: 'current' | 'newer';
}

export type PaperCropResolver = (req: PaperCropRequest) => Promise<string>;

export type PaperCropUnavailableReason =
  'no-crop' | 'missing' | 'archiving' | 'deleted' | 'failed' | 'too-large';

export class PaperCropUnavailableError extends Error {
  constructor(readonly reason: PaperCropUnavailableReason) {
    super(`paper-crop-unavailable:${reason}`);
    this.name = 'PaperCropUnavailableError';
  }
}

export type GetPaperWrittenCropRequest =
  | { storagePath: string }
  | {
      sessionId: string;
      responseKey: string;
      questionId: string;
      scan?: 'current' | 'newer';
    };

export type GetPaperWrittenCropResponse =
  | {
      status: 'ready';
      mimeType: 'image/webp' | 'image/png';
      data: string;
      source: 'storage' | 'drive';
    }
  | { status: 'not-available'; reason: PaperCropUnavailableReason };

export type GetPaperWrittenCropCall = (
  req: GetPaperWrittenCropRequest
) => Promise<GetPaperWrittenCropResponse>;

export const PAPER_CROP_CALLABLE = 'getPaperWrittenCropV1';

export function cropDataUrl(
  res: GetPaperWrittenCropResponse
): string | PaperCropUnavailableError {
  if (res.status === 'ready') return `data:${res.mimeType};base64,${res.data}`;
  return new PaperCropUnavailableError(res.reason);
}

export function paperCropSource(
  artifact: ResponseArtifact | null,
  archive: ArtifactArchiveEntry | undefined
): 'drive' | 'callable' | null {
  if (!artifact) return null;
  const status = archive?.archiveStatus;
  if (status === 'deleted' || status === 'deleting' || status === 'lost')
    return null;
  if (status === 'archived' && archive?.driveFileId) return 'drive';
  return 'callable';
}

export interface PaperCropResolverDeps {
  resolveDriveFile?: TakeUrlResolver;
  callCrop: GetPaperWrittenCropCall;
}

export function createPaperCropResolver(
  deps: PaperCropResolverDeps
): PaperCropResolver {
  const viaCallable = async (req: PaperCropRequest) => {
    const out = cropDataUrl(
      await deps.callCrop({
        sessionId: req.sessionId,
        responseKey: req.responseKey,
        questionId: req.questionId,
        ...(req.scan === 'newer' ? { scan: 'newer' as const } : {}),
      })
    );
    if (out instanceof PaperCropUnavailableError) throw out;
    return out;
  };
  return async (req) => {
    if (req.scan === 'newer') return viaCallable(req);
    const source = paperCropSource(req.artifact, req.archive);
    if (source === null)
      throw new PaperCropUnavailableError(req.artifact ? 'deleted' : 'no-crop');
    const driveFileId = req.archive?.driveFileId;
    if (source === 'drive' && driveFileId && deps.resolveDriveFile) {
      try {
        return await deps.resolveDriveFile(driveFileId);
      } catch {
        // A lapsed grant or a moved file; the server can still read it.
      }
    }
    return viaCallable(req);
  };
}

interface AnswerRef {
  sessionId: string;
  responseKey: string;
  questionId: string;
}

export interface PaperWrittenActions {
  updateTranscript: (
    req: AnswerRef & {
      text: string;
      expectedScanId?: string;
      confirmSnapshotRewrite?: boolean;
    }
  ) => Promise<{ answer: string; snapshotRewritten: boolean }>;
  applyNewerScan: (
    req: AnswerRef
  ) => Promise<{ scanId: string; paperTranscript: 'pending' | 'blank' }>;
  transcribeBlank: (req: AnswerRef) => Promise<unknown>;
  retry: (req: AnswerRef) => Promise<unknown>;
  setBubble?: (req: AnswerRef & { answer: string }) => Promise<unknown>;
}

export const PAPER_WRITTEN_CALLABLES = {
  updateTranscript: 'updatePaperTranscriptV1',
  applyNewerScan: 'applyPaperNewerScanV1',
  transcribeBlank: 'transcribePaperBlankV1',
  retry: 'retryPaperTranscriptionV1',
  setBubble: 'setPaperBubbleAnswerV1',
} as const;

export function needsSnapshotConfirm(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; details?: { reason?: string } };
  return (
    (e.code === 'functions/failed-precondition' ||
      e.code === 'failed-precondition') &&
    e.details?.reason === 'confirm-snapshot-rewrite'
  );
}

export function isScanSuperseded(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  return code === 'functions/aborted' || code === 'aborted';
}

export function transcriptHtmlToEditText(html: string): string {
  if (!html) return '';
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const blocks = Array.from(doc.body.querySelectorAll('p'));
  const parts =
    blocks.length > 0
      ? blocks.map((p) => p.textContent ?? '')
      : [doc.body.textContent ?? ''];
  return parts
    .map((s) => s.trim())
    .filter(Boolean)
    .join('\n\n');
}

export interface UncertainSnippet {
  before: string;
  flagged: string;
  after: string;
}

const CONTEXT_WORDS = 3;

export function uncertainSnippets(
  raw: string | undefined,
  spans: { start: number; end: number }[] | undefined
): UncertainSnippet[] {
  if (!raw || !spans?.length) return [];
  return [...spans]
    .filter((s) => s.start >= 0 && s.end > s.start && s.start < raw.length)
    .sort((a, b) => a.start - b.start)
    .map(({ start, end }) => {
      const stop = Math.min(end, raw.length);
      const before = raw.slice(0, start).split(/\s+/);
      const after = raw.slice(stop).split(/\s+/);
      const lead = before.slice(-CONTEXT_WORDS - 1).join(' ');
      const tail = after.slice(0, CONTEXT_WORDS + 1).join(' ');
      return {
        before: before.length > CONTEXT_WORDS + 1 ? `…${lead}` : lead,
        flagged: raw.slice(start, stop),
        after: after.length > CONTEXT_WORDS + 1 ? `${tail}…` : tail,
      };
    });
}
