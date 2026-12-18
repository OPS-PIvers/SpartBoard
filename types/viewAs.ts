export interface ViewAsClaim {
  by: string;
  sid: string;
  ro: boolean;
  adminTarget: boolean;
  exp: number;
}

export interface ViewAsSessionDoc {
  by: string;
  targetEmail: string;
  targetUid: string;
  adminTarget: boolean;
  unlocked: boolean;
  reason: string | null;
  createdAt: unknown;
  expiresAt: unknown;
  endedAt: unknown;
}

export interface StartViewAsSessionRequest {
  targetEmail: string;
}

export interface StartViewAsSessionResponse {
  sid: string;
  token: string;
  targetUid: string;
  targetEmail: string;
  adminTarget: boolean;
  expiresAt: number;
  canUnlock?: boolean;
}

export type StudentPreviewKind =
  'quiz' | 'video-activity' | 'guided-learning' | 'activity-wall';

export interface StudentPreviewHandoff {
  sid: string;
  token: string;
  studentUid: string;
  kind: StudentPreviewKind;
  sessionId: string;
  studentKey: string;
  expiresAt: number;
}

export interface StartViewAsStudentRequest {
  kind: StudentPreviewKind;
  sessionId: string;
  studentKey: string;
}

export type StartViewAsStudentResponse = StudentPreviewHandoff;

export type ViewAsSessionAction = 'renew' | 'unlock' | 'end';

export interface UpdateViewAsSessionRequest {
  action: ViewAsSessionAction;
  reason?: string;
  sid?: string;
}

export interface UpdateViewAsSessionResponse {
  token?: string;
  expiresAt?: number;
  unlocked?: boolean;
  ended?: boolean;
}

export const VIEW_AS_CLIENT_AUDIT_ACTIONS = [
  'view_as_save',
  'view_as_approve',
  'view_as_outward',
] as const;

export type ViewAsAuditAction =
  | 'view_as_start'
  | 'view_as_student'
  | 'view_as_renew'
  | 'view_as_unlock'
  | 'view_as_end'
  | 'view_as_revert'
  | (typeof VIEW_AS_CLIENT_AUDIT_ACTIONS)[number];

export interface ViewAsAuditEntry {
  action: ViewAsAuditAction;
  sid: string;
  email: string;
  targetEmail: string;
  targetUid: string;
  path?: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
  timestamp: unknown;
}

export const VIEW_AS_LOG_ACTIONS = [
  'view_as_start',
  'view_as_student',
  'view_as_renew',
  'view_as_unlock',
  'view_as_end',
  'view_as_save',
  'view_as_approve',
  'view_as_outward',
  'view_as_revert',
] as const satisfies readonly ViewAsAuditAction[];

export interface RevertViewAsChangeRequest {
  logId: string;
  force?: boolean;
  seen?: Record<string, unknown>;
}

export type RevertViewAsChangeResponse =
  | { status: 'reverted' }
  | { status: 'conflict'; current: Record<string, unknown> }
  | { status: 'missing' }
  | { status: 'already' };
