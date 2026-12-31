import {
  checkMiniAppSource,
  readAnswerKey,
  readManifest,
  type AnswerKeyEntry,
  type ManifestQuestion,
} from './shared/miniAppGrading';
import { isRecord } from './utils/guards';

/** What the widget's AI generator returns for an app built with results on. */
export interface GeneratedMiniAppResults {
  collectsResults: boolean;
  manifest: { questions: ManifestQuestion[] };
  answerKey: { questions: Record<string, AnswerKeyEntry> };
  problems: string[];
}

/** The `results` field of a mini-app request: on, with the editor's current questions for an edit. */
export interface MiniAppResultsRequest {
  manifest: unknown;
  answerKey: unknown;
  collectsResults: boolean;
}

/** Reads the request's `results` field; anything but an object means the old Submit protocol. */
export function readMiniAppResultsRequest(
  raw: unknown
): MiniAppResultsRequest | null {
  if (raw === true)
    return { manifest: null, answerKey: null, collectsResults: false };
  if (!isRecord(raw)) return null;
  return {
    manifest: raw.manifest ?? null,
    answerKey: raw.answerKey ?? null,
    collectsResults: raw.collectsResults === true,
  };
}

const hasComma = (v: unknown): boolean =>
  typeof v === 'string' && v.includes(',');

/** Normalizes the model's key entry to what the editor round-trips; null drops it. */
function keyEntryFor(
  type: ManifestQuestion['type'],
  entry: AnswerKeyEntry
): AnswerKeyEntry | null {
  if (type === 'other') return null;
  if (type === 'short') {
    // The editor keeps short answers as one comma-separated accepted list.
    const accepted = [
      ...new Set([
        ...(entry.accepted ?? []),
        ...(typeof entry.correct === 'string' ? [entry.correct] : []),
      ]),
    ].filter((v) => v.trim() !== '');
    if (accepted.length === 0 || accepted.some(hasComma)) return null;
    return { accepted };
  }
  if (
    (type === 'multi' || type === 'order') &&
    Array.isArray(entry.correct) &&
    (entry.correct as unknown[]).some(hasComma)
  )
    return null;
  return entry;
}

/** Normalizes the model's manifest and key; on an edit, fields the model left out keep their current values. */
export function readGeneratedMiniAppResults(
  parsed: Record<string, unknown>,
  html: string,
  current: MiniAppResultsRequest | null = null
): GeneratedMiniAppResults {
  const collectsResults =
    typeof parsed.collects_results === 'boolean' || !current
      ? parsed.collects_results === true
      : current.collectsResults;
  if (!collectsResults)
    return {
      collectsResults: false,
      manifest: { questions: [] },
      answerKey: { questions: {} },
      problems: [],
    };
  const rawManifest =
    parsed.manifest === undefined && current
      ? current.manifest
      : parsed.manifest;
  const rawKey =
    parsed.answer_key === undefined && current
      ? current.answerKey
      : parsed.answer_key;
  const questions = readManifest(rawManifest);
  const types = new Map(questions.map((q) => [q.id, q.type]));
  const key: Record<string, AnswerKeyEntry> = {};
  for (const [id, entry] of readAnswerKey(rawKey)) {
    const type = types.get(id);
    const kept = type ? keyEntryFor(type, entry) : null;
    if (kept) key[id] = kept;
  }
  return {
    collectsResults: true,
    manifest: { questions },
    answerKey: { questions: key },
    problems: checkMiniAppSource(html, { questions }, { questions: key }),
  };
}

/** Adds the app's current questions and key to an edit prompt, so the model keeps them in step with the code. */
export function miniAppEditResultsBlock(req: MiniAppResultsRequest): string {
  const manifest = JSON.stringify(
    req.collectsResults ? { questions: readManifest(req.manifest) } : null
  );
  const key = JSON.stringify(
    req.collectsResults
      ? { questions: Object.fromEntries(readAnswerKey(req.answerKey)) }
      : null
  );
  const fence = (s: string) =>
    s.replace(/<\/current_results>/gi, '<\\/current_results>');
  return `<current_results>
collects_results: ${req.collectsResults}
manifest: ${fence(manifest)}
answer_key: ${fence(key)}
</current_results>`;
}
