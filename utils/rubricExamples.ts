// Scoring-guide example responses are teacher-only. Mirrored byte-for-byte below the marker in functions/src/rubricExamples.ts.
// ---- shared body ----

interface ExampleRow {
  id: string;
  guide?: { examples?: string[] };
}

interface ExampleRubric {
  criteria: ExampleRow[];
}

/** Copy with every example response removed; guide rows keep their marker so they still render as a guide. */
export function stripRubricExamples<T extends ExampleRubric>(rubric: T): T {
  if (!(rubric.criteria ?? []).some((c) => c.guide !== undefined))
    return rubric;
  return {
    ...rubric,
    criteria: rubric.criteria.map((c) => (c.guide ? { ...c, guide: {} } : c)),
  };
}

/** `{ criterionId: examples }` for rows with at least one non-empty example. */
export function rubricExamplesByCriterion(
  rubric: ExampleRubric
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const c of rubric.criteria) {
    const examples = (c.guide?.examples ?? [])
      .map((e) => e.trim())
      .filter(Boolean);
    if (examples.length > 0) out[c.id] = examples;
  }
  return out;
}

/** Puts `rubricExamplesByCriterion` output back on its guide rows; rows without a guide stay as they are. */
export function withRubricExamples<T extends ExampleRubric>(
  rubric: T,
  examples: Record<string, string[]> | null | undefined
): T {
  if (!examples || Object.keys(examples).length === 0) return rubric;
  return {
    ...rubric,
    criteria: rubric.criteria.map((c) =>
      c.guide && examples[c.id]
        ? { ...c, guide: { ...c.guide, examples: examples[c.id] } }
        : c
    ),
  };
}
