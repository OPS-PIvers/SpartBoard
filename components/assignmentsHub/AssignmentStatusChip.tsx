import React from 'react';
import { useTranslation } from 'react-i18next';

export type AssignmentStudentStatus =
  'not-started' | 'in-progress' | 'submitted' | 'graded';

const STATUS_STYLES: Record<AssignmentStudentStatus, string> = {
  'not-started': 'text-slate-500',
  'in-progress': 'text-amber-700',
  submitted: 'text-brand-blue-primary',
  graded: 'text-emerald-700',
};

const STATUS_LABEL_KEYS: Record<
  AssignmentStudentStatus,
  { key: string; fallback: string }
> = {
  'not-started': {
    key: 'assignmentsHub.status.notStarted',
    fallback: 'Not started',
  },
  'in-progress': {
    key: 'assignmentsHub.status.inProgress',
    fallback: 'In progress',
  },
  submitted: { key: 'assignmentsHub.status.submitted', fallback: 'Submitted' },
  graded: { key: 'assignmentsHub.status.graded', fallback: 'Graded' },
};

export const AssignmentStatusChip: React.FC<{
  status: AssignmentStudentStatus;
}> = ({ status }) => {
  const { t } = useTranslation();
  const { key, fallback } = STATUS_LABEL_KEYS[status];
  return (
    <span className={`text-xxs font-bold ${STATUS_STYLES[status]}`}>
      {t(key, { defaultValue: fallback })}
    </span>
  );
};
