import type { QuizAssignment } from '@/types';
import type { QuizAssignmentSettingsPatch } from '@/hooks/quizAssignments/types';

// The live session's Tab warnings value wins, since the old monitor switch wrote only the session.
export function withLiveTabWarnings(
  a: QuizAssignment,
  live: { id: string; tabWarningsEnabled?: boolean } | null | undefined
): QuizAssignment {
  return live?.id === a.id && live.tabWarningsEnabled !== undefined
    ? {
        ...a,
        sessionOptions: {
          ...a.sessionOptions,
          tabWarningsEnabled: live.tabWarningsEnabled,
        },
      }
    : a;
}

// Adds the shown Tab warnings value to a save when it differs from the stored one, so both docs match.
export function syncTabWarningsEdit(
  patch: QuizAssignmentSettingsPatch,
  shown: boolean | undefined,
  stored: boolean | undefined
): QuizAssignmentSettingsPatch {
  if (
    shown === undefined ||
    shown === stored ||
    'tabWarningsEnabled' in (patch.sessionOptionEdits ?? {})
  )
    return patch;
  return {
    ...patch,
    sessionOptionEdits: {
      ...patch.sessionOptionEdits,
      tabWarningsEnabled: shown,
    },
  };
}
