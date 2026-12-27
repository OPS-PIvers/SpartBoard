import React from 'react';
import { useTranslation } from 'react-i18next';
import { AtSign, Activity as ActivityIcon } from 'lucide-react';
import type { PlcActivityEvent } from '@/types';
import {
  EVENT_VISUALS,
  describeActivityEvent,
  formatActivityRelativeTime,
  isMentionOfSelf,
} from './activityDescriptions';

export const PlcActivityRow: React.FC<{
  event: PlcActivityEvent;
  selfUid: string | null;
}> = ({ event, selfUid }) => {
  const { t, i18n } = useTranslation();
  const mention = isMentionOfSelf(event, selfUid);
  const visuals = EVENT_VISUALS[event.type];
  const Icon = mention ? AtSign : (visuals?.Icon ?? ActivityIcon);
  const iconColor = mention
    ? 'text-brand-red-primary'
    : (visuals?.color ?? 'text-slate-500');
  const description = describeActivityEvent(event, t, selfUid);
  const when = formatActivityRelativeTime(event.createdAt, t, i18n.language);

  return (
    <li
      className={`flex items-start gap-3 px-3 py-2.5 rounded-xl transition-colors ${
        mention
          ? 'bg-brand-red-primary/5 ring-1 ring-inset ring-brand-red-primary/20'
          : 'hover:bg-slate-50'
      }`}
    >
      <div
        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 ${iconColor}`}
      >
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-snug text-slate-700">{description}</p>
        <div className="mt-0.5 flex items-center gap-2">
          <time className="text-xs text-slate-500">{when}</time>
          {mention && (
            <span className="inline-flex items-center gap-1 rounded-full bg-brand-red-primary/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-brand-red-primary">
              <AtSign className="h-2.5 w-2.5" aria-hidden="true" />
              {t('plcDashboard.activity.mentionBadge', {
                defaultValue: 'Mentioned you',
              })}
            </span>
          )}
        </div>
      </div>
    </li>
  );
};
