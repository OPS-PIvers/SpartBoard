import type { QuizAssignment } from '@/types';
import type { QuizAssignmentSettingsPatch } from '@/hooks/quizAssignments/types';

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
