// Generated from utils/quizModificationLevels.ts by tests/serverMirrorParity.test.ts; rerun it with UPDATE_MODIFICATION_LEVELS_COPY=1.
export const MODIFICATION_LEVELS_FEATURE = 'modification-levels';

export type ModificationLevel = 1 | 2;
export type ServedModificationLevel = 0 | ModificationLevel;

export interface ModifiedVersionParts<Audio = unknown, RubricT = unknown> {
  text?: string;
  stimulusIds?: string[];
  promptAudio?: Audio;
  answer?: string;
  rubricSnapshot?: RubricT;
  rubricId?: string;
}

export interface LevelledQuestion<Audio = unknown, RubricT = unknown> {
  modifiedText?: string;
  modifiedStimulusIds?: string[];
  modifiedPromptAudio?: Audio;
  modifiedRubricSnapshot?: RubricT;
  modifiedRubricId?: string;
  calc?: { modifiedAnswer?: string; level2Answer?: string };
  modifiedLevel2?: ModifiedVersionParts<Audio, RubricT>;
}

export function modificationLevelOf(
  override:
    | { modifiedQuestions?: unknown; modificationLevel?: unknown }
    | null
    | undefined
): ServedModificationLevel {
  if (override?.modifiedQuestions !== true) return 0;
  return override.modificationLevel === 2 ? 2 : 1;
}

export function servedLevelOf(
  response: { modificationLevel?: unknown } | null | undefined,
  override: Parameters<typeof modificationLevelOf>[0]
): ServedModificationLevel {
  const saved = response?.modificationLevel;
  return saved === 0 || saved === 1 || saved === 2
    ? saved
    : modificationLevelOf(override);
}

export function modificationLevelFields(level: ServedModificationLevel): {
  modifiedQuestions?: true;
  modificationLevel?: 2;
} {
  if (level === 0) return {};
  return level === 2
    ? { modifiedQuestions: true, modificationLevel: 2 }
    : { modifiedQuestions: true };
}

const hasText = (s: string | undefined): boolean => !!s?.trim();

const ownsPrompt = (p: ModifiedVersionParts | undefined): boolean =>
  !!p && (hasText(p.text) || !!p.promptAudio);

export function level1Parts<A, R>(
  q: LevelledQuestion<A, R>
): ModifiedVersionParts<A, R> {
  const out: ModifiedVersionParts<A, R> = {};
  if (q.modifiedText !== undefined) out.text = q.modifiedText;
  if (q.modifiedStimulusIds?.length) out.stimulusIds = q.modifiedStimulusIds;
  if (q.modifiedPromptAudio) out.promptAudio = q.modifiedPromptAudio;
  if (q.calc?.modifiedAnswer) out.answer = q.calc.modifiedAnswer;
  if (q.modifiedRubricSnapshot) out.rubricSnapshot = q.modifiedRubricSnapshot;
  if (q.modifiedRubricId) out.rubricId = q.modifiedRubricId;
  return out;
}

export function modifiedPartsFor<A, R>(
  q: LevelledQuestion<A, R>,
  level: ModificationLevel
): ModifiedVersionParts<A, R> {
  const l1 = level1Parts(q);
  const l2 = q.modifiedLevel2;
  if (level === 1 || !l2) return l1;
  const out: ModifiedVersionParts<A, R> = {};
  const prompt = ownsPrompt(l2) ? l2 : l1;
  if (prompt.text !== undefined) out.text = prompt.text;
  if (prompt.promptAudio) out.promptAudio = prompt.promptAudio;
  if (prompt.answer) out.answer = prompt.answer;
  const stimuli = l2.stimulusIds?.length ? l2.stimulusIds : l1.stimulusIds;
  if (stimuli?.length) out.stimulusIds = stimuli;
  const rubric = l2.rubricSnapshot ? l2 : l1;
  if (rubric.rubricSnapshot) out.rubricSnapshot = rubric.rubricSnapshot;
  if (rubric.rubricId) out.rubricId = rubric.rubricId;
  return out;
}

export function modifiedTextFor(
  q: LevelledQuestion,
  level: ServedModificationLevel
): string | undefined {
  if (level === 0) return undefined;
  const text = modifiedPartsFor(q, level).text;
  return hasText(text) ? text : undefined;
}

export function compactLevel2<P extends ModifiedVersionParts>(
  level2: P | undefined
): P | undefined {
  if (!level2) return undefined;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(level2)) {
    if (value === undefined || value === '') continue;
    if (Array.isArray(value) && value.length === 0) continue;
    out[key] = value;
  }
  return Object.keys(out).length > 0 ? (out as P) : undefined;
}

export function hasLevel2Version(q: LevelledQuestion): boolean {
  const l2 = q.modifiedLevel2;
  return (
    !!l2 && (ownsPrompt(l2) || !!l2.stimulusIds?.length || !!l2.rubricSnapshot)
  );
}

export function hasModifiedVersion(q: LevelledQuestion): boolean {
  return (
    hasText(q.modifiedText) ||
    !!q.modifiedRubricSnapshot ||
    !!q.modifiedStimulusIds?.length ||
    !!q.modifiedPromptAudio ||
    hasLevel2Version(q)
  );
}

export function withModificationLevel<Q extends LevelledQuestion<A, R>, A, R>(
  q: Q,
  level: ServedModificationLevel
): Q {
  if (level !== 2 || !q.modifiedLevel2) return q;
  const parts = modifiedPartsFor<A, R>(q, 2);
  const out = { ...q };
  delete out.modifiedText;
  delete out.modifiedStimulusIds;
  delete out.modifiedPromptAudio;
  delete out.modifiedRubricSnapshot;
  delete out.modifiedRubricId;
  delete out.modifiedLevel2;
  if (parts.text !== undefined) out.modifiedText = parts.text;
  if (parts.stimulusIds?.length) out.modifiedStimulusIds = parts.stimulusIds;
  if (parts.promptAudio) out.modifiedPromptAudio = parts.promptAudio;
  if (parts.rubricSnapshot) out.modifiedRubricSnapshot = parts.rubricSnapshot;
  if (parts.rubricId) out.modifiedRubricId = parts.rubricId;
  if (q.calc) {
    const calc = { ...q.calc };
    delete calc.modifiedAnswer;
    if (parts.answer) calc.modifiedAnswer = parts.answer;
    out.calc = calc;
  }
  return out;
}

export function calcForLevel<
  C extends { modifiedAnswer?: string; level2Answer?: string },
>(calc: C, level: ServedModificationLevel): C {
  if (level !== 2) return calc;
  const out = { ...calc };
  delete out.modifiedAnswer;
  delete out.level2Answer;
  if (calc.level2Answer) out.modifiedAnswer = calc.level2Answer;
  return out;
}
