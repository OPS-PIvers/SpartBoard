import type { GlobalFeaturePermission } from '@/types';
import type { AuthContextType } from '@/context/AuthContextValue';

export const QUIZ_MEDIA_FEATURE_ID = 'quiz-media-response';

export type ResolvePermissionAccess = (
  permission: GlobalFeaturePermission,
  email: string | null
) => boolean;

export interface QuizMediaAccessContext {
  permission: GlobalFeaturePermission | undefined;
  email: string | null;
  resolveAccess: ResolvePermissionAccess;
}

export function canAccessQuizMediaResponse(
  ctx: QuizMediaAccessContext
): boolean {
  const { permission, email, resolveAccess } = ctx;
  if (!permission) return false;
  return resolveAccess(permission, email);
}

export const QUIZ_WHITEBOARD_FEATURE_ID = 'quiz-whiteboard-response';

export function canAccessQuizWhiteboardResponse(
  auth: Pick<AuthContextType, 'canAccessQuizMediaResponse' | 'canAccessFeature'>
): boolean {
  return (
    auth.canAccessQuizMediaResponse() &&
    auth.canAccessFeature(QUIZ_WHITEBOARD_FEATURE_ID)
  );
}
