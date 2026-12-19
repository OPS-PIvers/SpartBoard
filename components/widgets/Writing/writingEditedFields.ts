import type { WritingAssignmentDefinition } from '@/types';

export const editedFields = (a: WritingAssignmentDefinition): string =>
  JSON.stringify([
    a.title,
    a.prompt,
    a.stimuli ?? [],
    a.minWords ?? null,
    a.maxWords ?? null,
    a.enforceWordLimit ?? false,
    a.grading,
    a.targets?.length ? a.targets : null,
    a.folderId ?? null,
  ]);
