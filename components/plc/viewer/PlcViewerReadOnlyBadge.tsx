import React from 'react';
import { useTranslation } from 'react-i18next';
import { Eye } from 'lucide-react';

interface PlcViewerReadOnlyBadgeProps {
  note?: string;
  className?: string;
}

export const PlcViewerReadOnlyBadge: React.FC<PlcViewerReadOnlyBadgeProps> = ({
  note,
  className,
}) => {
  const { t } = useTranslation();
  const label = t('plcDashboard.viewer.badge', {
    defaultValue: 'View only',
  });
  const tooltip =
    note ??
    t('plcDashboard.viewer.badgeTooltip', {
      defaultValue:
        'You have viewer access to this PLC. You can read everything, but creating, editing, and deleting are turned off.',
    });
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xxs font-semibold uppercase tracking-wider text-slate-500 ${
        className ?? ''
      }`}
      title={tooltip}
    >
      <Eye className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
      {label}
      <span className="sr-only">{tooltip}</span>
    </span>
  );
};
