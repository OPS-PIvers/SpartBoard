import type { ChecklistConfig } from '@/types';

export interface ChecklistStudent {
  id: string;
  label: string;
}

type RosterStudent = { id: string; firstName: string; lastName: string };

const lines = (text: string | undefined): string[] =>
  (text ?? '')
    .split('\n')
    .map((n) => n.trim())
    .filter((n) => n);

export function checklistStudents(
  config: ChecklistConfig,
  rosterStudents: readonly RosterStudent[] | null,
  inPool: ReadonlySet<string> | null
): ChecklistStudent[] {
  if ((config.mode ?? 'manual') !== 'roster') return [];
  if ((config.rosterMode ?? 'class') === 'class' && rosterStudents) {
    return rosterStudents
      .filter((s) => !inPool || inPool.has(s.id))
      .map((s) => ({
        id: s.id,
        label: `${s.firstName} ${s.lastName}`.trim(),
      }));
  }
  const firsts = lines(config.firstNames);
  const lasts = lines(config.lastNames);
  return Array.from({ length: Math.max(firsts.length, lasts.length) }, (_, i) =>
    `${firsts[i] || ''} ${lasts[i] || ''}`.trim()
  )
    .filter((name) => name)
    .map((name) => ({ id: name, label: name }));
}
