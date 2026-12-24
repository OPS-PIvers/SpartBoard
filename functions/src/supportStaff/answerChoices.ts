type Doc = Record<string, unknown>;

const isDoc = (v: unknown): v is Doc =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const strings = (v: unknown): string[] | null =>
  Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : null;

const hashIndex = (seed: string, size: number): number => {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1)
    h = (h * 31 + seed.charCodeAt(i)) | 0;
  return Math.abs(h) % size;
};

export function hiddenAnswerTexts(
  keyed: readonly unknown[],
  served: readonly unknown[],
  answerChoices: 2 | 3
): Record<string, string[]> | undefined {
  const choicesById = new Map<string, string[]>();
  for (const q of served) {
    const choices = isDoc(q) ? strings(q.choices) : null;
    if (isDoc(q) && typeof q.id === 'string' && choices)
      choicesById.set(q.id, choices);
  }
  const out: Record<string, string[]> = {};
  for (const q of keyed) {
    if (!isDoc(q) || q.type !== 'MC' || typeof q.id !== 'string') continue;
    const right = q.correctAnswer;
    const choices = choicesById.get(q.id);
    if (typeof right !== 'string' || !choices?.includes(right)) continue;
    const wrong =
      strings(q.incorrectAnswers)?.filter((c) => choices.includes(c)) ??
      choices.filter((c) => c !== right);
    if (wrong.length < 2) continue;
    const pick = hashIndex(q.id, wrong.length);
    const drop =
      answerChoices === 3 ? [wrong[pick]] : wrong.filter((_, i) => i !== pick);
    const texts = [...new Set(drop)].filter(
      (text) => text !== right && choices.includes(text)
    );
    if (texts.length > 0) out[q.id] = texts;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export interface QuizChoiceSource {
  keyed: readonly unknown[] | null;
  served: readonly unknown[];
}

export async function withAnswerChoicesApplied(
  current: Doc,
  next: Doc,
  load: () => Promise<QuizChoiceSource | null>
): Promise<Doc> {
  const out = { ...next };
  if (
    current.answerChoices !== undefined &&
    current.answerChoices !== out.answerChoices
  )
    delete out.hiddenOptionIdsByQuestion;
  const limit = out.answerChoices;
  if ((limit !== 2 && limit !== 3) || out.hiddenOptionIdsByQuestion) return out;
  const source = await load();
  const hidden =
    source?.keyed && hiddenAnswerTexts(source.keyed, source.served, limit);
  return hidden ? { ...out, hiddenOptionIdsByQuestion: hidden } : out;
}
