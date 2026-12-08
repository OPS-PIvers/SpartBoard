// Scoring-guide rubric rows read by AI: shared by quiz document import and Import's rubric reader.
import { Type, type Schema } from '@google/genai';

export interface AiRubricCriterion {
  /** The row's letter as printed, e.g. "A". */
  letter: string;
  prompt: string;
  /** The row's maximum, from the points column. */
  points: number;
  /** "Credit received for" lines, verbatim (V3). */
  credit: string[];
  /** "NOT ACCEPTABLE" and "NO POINTS AWARDED IF" lines, verbatim (V3). */
  notes: string[];
}

export const MAX_CRITERIA = 26;

export const RUBRIC_ROW_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: ['letter', 'prompt', 'points', 'credit', 'notes'],
  properties: {
    letter: { type: Type.STRING },
    prompt: { type: Type.STRING },
    points: { type: Type.NUMBER },
    credit: { type: Type.ARRAY, items: { type: Type.STRING } },
    notes: { type: Type.ARRAY, items: { type: Type.STRING } },
  },
};

const asString = (value: unknown): string =>
  typeof value === 'string' ? value : '';

export function asStringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value
        .map(asString)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
}

/** The model's rows as criteria; unreadable points become 0 with a warning pushed onto `warnings`. */
export function normalizeRubricRows(
  value: unknown,
  warnings: string[]
): AiRubricCriterion[] {
  const criteria: AiRubricCriterion[] = [];
  const rows = Array.isArray(value) ? value : [];
  for (const item of rows.slice(0, MAX_CRITERIA)) {
    const c = (item ?? {}) as Record<string, unknown>;
    const prompt = asString(c.prompt).trim();
    const letter = asString(c.letter).trim().toUpperCase();
    if (!prompt && !letter) continue;
    const raw = Number(c.points);
    const points = Number.isFinite(raw) && raw >= 0 ? raw : 0;
    if (points !== raw)
      warnings.push(
        `Row ${letter || criteria.length + 1} has no readable points, so it was set to 0.`
      );
    criteria.push({
      letter,
      prompt,
      points,
      credit: asStringList(c.credit),
      notes: asStringList(c.notes),
    });
  }
  if (rows.length > MAX_CRITERIA)
    warnings.push(`Only the first ${MAX_CRITERIA} rubric rows were read.`);
  return criteria;
}
