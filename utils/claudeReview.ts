export const CLAUDE_REVIEW_FIELD = 'claudeReviewPendingAt';

export interface ClaudeReviewable {
  id?: string;
  claudeReviewPendingAt?: number | null;
}

export const isClaudeReviewPending = (item: ClaudeReviewable): boolean =>
  typeof item.claudeReviewPendingAt === 'number';

export function withoutClaudeReview<T extends ClaudeReviewable>(item: T): T {
  if (!(CLAUDE_REVIEW_FIELD in item)) return item;
  const copy = { ...item };
  delete copy.claudeReviewPendingAt;
  return copy;
}
