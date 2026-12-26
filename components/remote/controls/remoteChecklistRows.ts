import type { ChecklistConfig } from '@/types';
import type { ChecklistStudent } from '@/components/widgets/Checklist/checklistStudents';

export interface RemoteChecklistRow {
  id: string;
  text: string;
  completed: boolean;
}

export function remoteChecklistRows(
  config: ChecklistConfig,
  students: readonly ChecklistStudent[]
): RemoteChecklistRow[] {
  if (config.mode !== 'roster') return config.items ?? [];
  const done = new Set(config.completedNames ?? []);
  return students.map(({ id, label }) => ({
    id,
    text: label,
    completed: done.has(id),
  }));
}

export function checklistCompletion(
  config: ChecklistConfig,
  isDone: (id: string, was: boolean) => boolean,
  students: readonly ChecklistStudent[]
): Partial<ChecklistConfig> {
  if (config.mode !== 'roster') {
    return {
      items: (config.items ?? []).map((item) => ({
        ...item,
        completed: isDone(item.id, item.completed),
      })),
    };
  }
  const shown = new Set(students.map((s) => s.id));
  const was = config.completedNames ?? [];
  return {
    completedNames: [
      ...was.filter((id) => !shown.has(id)),
      ...students
        .filter((s) => isDone(s.id, was.includes(s.id)))
        .map((s) => s.id),
    ],
  };
}
