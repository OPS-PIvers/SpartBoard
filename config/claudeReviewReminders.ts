export const CLAUDE_REVIEW_REMINDERS_SETTINGS_DOC = 'claude_review_reminders';

export interface ClaudeReviewRemindersSettings {
  enabled: boolean;
}

export const DEFAULT_CLAUDE_REVIEW_REMINDERS_SETTINGS: ClaudeReviewRemindersSettings =
  { enabled: true };

export function normalizeClaudeReviewRemindersSettings(
  raw: unknown
): ClaudeReviewRemindersSettings {
  if (!raw || typeof raw !== 'object') {
    return DEFAULT_CLAUDE_REVIEW_REMINDERS_SETTINGS;
  }
  return { enabled: (raw as { enabled?: unknown }).enabled !== false };
}
