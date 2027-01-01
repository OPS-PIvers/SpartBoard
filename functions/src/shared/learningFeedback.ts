export interface FeedbackStatement {
  id: string;
  text: string;
}

export const MAX_STATEMENTS = 10;
export const MAX_STATEMENT_TEXT = 200;
export const MAX_RATING = 5;

export function readStatements(raw: unknown): FeedbackStatement[] {
  if (!Array.isArray(raw)) return [];
  const out = new Map<string, FeedbackStatement>();
  for (const item of raw as unknown[]) {
    if (!item || typeof item !== 'object') continue;
    const s: Record<string, unknown> = { ...item };
    const id = typeof s.id === 'string' ? s.id.trim() : '';
    const text =
      typeof s.text === 'string'
        ? s.text.trim().slice(0, MAX_STATEMENT_TEXT).trim()
        : '';
    if (id && id.length <= 40 && text && !out.has(id))
      out.set(id, { id, text });
  }
  return [...out.values()].slice(0, MAX_STATEMENTS);
}
