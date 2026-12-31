import type { ProficiencyMethod } from '@/functions/src/shared/gradebookCore';

export const PROFICIENCY_METHODS: {
  value: ProficiencyMethod;
  label: string;
}[] = [
  { value: 'decaying', label: 'Decaying average (recent counts 65%)' },
  { value: 'mean', label: 'Mean of all evidence' },
  { value: 'recent', label: 'Most recent' },
  { value: 'highest', label: 'Highest' },
];
