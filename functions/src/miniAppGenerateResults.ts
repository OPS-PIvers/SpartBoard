import {
  checkMiniAppSource,
  isRecord,
  readAnswerKey,
  readManifest,
  type AnswerKeyEntry,
  type ManifestQuestion,
} from './miniAppGrading';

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

/** Normalizes the model's manifest and key: malformed questions dropped, key entries kept only for real questions. */
export function readGeneratedMiniAppResults(
  parsed: Record<string, unknown>,
  html: string
): GeneratedMiniAppResults {
  const collectsResults = parsed.collects_results === true;
  if (!collectsResults)
    return {
      collectsResults: false,
      manifest: { questions: [] },
      answerKey: { questions: {} },
      problems: [],
    };
  const questions = readManifest(parsed.manifest);
  const key: Record<string, AnswerKeyEntry> = {};
  const types = new Map(questions.map((q) => [q.id, q.type]));
  for (const [id, entry] of readAnswerKey(parsed.answer_key)) {
    const type = types.get(id);
    if (!type || type === 'other') continue;
    // The editor keeps short answers as an accepted list.
    if (
      type === 'short' &&
      !entry.accepted?.length &&
      typeof entry.correct === 'string'
    )
      key[id] = { accepted: [entry.correct] };
    else key[id] = entry;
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
