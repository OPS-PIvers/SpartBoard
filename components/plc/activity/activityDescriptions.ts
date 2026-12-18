import type { ComponentType } from 'react';
import type { TFunction } from 'i18next';
import {
  UserPlus,
  UserMinus,
  Shield,
  FilePlus2,
  Share2,
  BarChart3,
  Users,
  StickyNote,
  MessageSquare,
  Trash2,
  RotateCcw,
  Printer,
} from 'lucide-react';
import type { PlcActivityEvent, PlcActivityType } from '@/types';
import { MENTION_ACTIVITY_TARGET_TYPE } from '@/hooks/usePlcComments';

export const EVENT_VISUALS: Record<
  PlcActivityType,
  { Icon: ComponentType<{ className?: string }>; color: string }
> = {
  member_joined: { Icon: UserPlus, color: 'text-emerald-600' },
  member_left: { Icon: UserMinus, color: 'text-slate-500' },
  role_changed: { Icon: Shield, color: 'text-brand-blue-primary' },
  assessment_created: { Icon: FilePlus2, color: 'text-brand-blue-primary' },
  assessment_shared: { Icon: Share2, color: 'text-brand-blue-primary' },
  assessment_results_ready: { Icon: BarChart3, color: 'text-amber-600' },
  meeting_held: { Icon: Users, color: 'text-brand-blue-primary' },
  note_created: { Icon: StickyNote, color: 'text-amber-600' },
  comment_added: { Icon: MessageSquare, color: 'text-brand-blue-primary' },
  item_deleted: { Icon: Trash2, color: 'text-brand-red-primary' },
  item_restored: { Icon: RotateCcw, color: 'text-emerald-600' },
  paper_printed: { Icon: Printer, color: 'text-brand-blue-primary' },
};

export const EVENT_DEFAULTS: Record<PlcActivityType, string> = {
  member_joined: '{{actor}} joined the PLC',
  member_left: '{{actor}} left the PLC',
  role_changed: '{{actor}} changed {{target}}’s role',
  assessment_created: '{{actor}} created {{target}}',
  assessment_shared: '{{actor}} shared {{target}}',
  assessment_results_ready: 'Results are ready for {{target}}',
  meeting_held: '{{actor}} held a meeting',
  note_created: '{{actor}} added a note: {{target}}',
  comment_added: '{{actor}} commented on {{target}}',
  item_deleted: '{{actor}} deleted {{target}}',
  item_restored: '{{actor}} restored {{target}}',
  paper_printed: '{{actor}} printed response sheets for {{target}}',
};

export function isMentionOfSelf(
  event: PlcActivityEvent,
  selfUid: string | null
): boolean {
  return (
    !!selfUid &&
    event.type === 'comment_added' &&
    event.targetType === MENTION_ACTIVITY_TARGET_TYPE &&
    event.targetId === selfUid
  );
}

export function describeActivityEvent(
  event: PlcActivityEvent,
  t: TFunction,
  selfUid: string | null
): string {
  const actor =
    event.actorName.trim() ||
    t('plcDashboard.activity.unknownActor', { defaultValue: 'Someone' });

  if (isMentionOfSelf(event, selfUid)) {
    return t('plcDashboard.activity.youMentioned', {
      actor,
      defaultValue: '{{actor}} mentioned you in a comment',
    });
  }

  const untitled = t('plcDashboard.activity.untitled', {
    defaultValue: 'an item',
  });
  const target =
    event.targetType === MENTION_ACTIVITY_TARGET_TYPE
      ? untitled
      : event.targetTitle?.trim()
        ? event.targetTitle.trim()
        : untitled;

  return t(`plcDashboard.activity.event.${event.type}`, {
    actor,
    target,
    defaultValue: EVENT_DEFAULTS[event.type],
  });
}

export function formatActivityRelativeTime(
  createdAt: number,
  t: TFunction,
  locale?: string,
  now: number = Date.now()
): string {
  const justNow = t('plcDashboard.activity.justNow', {
    defaultValue: 'Just now',
  });
  if (createdAt <= 0) return justNow;
  const diffMs = now - createdAt;
  if (diffMs < 60_000) return justNow;
  const fmt = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 60) return fmt.format(-minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return fmt.format(-hours, 'hour');
  const days = Math.floor(hours / 24);
  if (days < 7) return fmt.format(-days, 'day');
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return fmt.format(-weeks, 'week');
  const months = Math.floor(days / 30);
  if (months < 12) return fmt.format(-months, 'month');
  return fmt.format(-Math.floor(days / 365), 'year');
}

export function splitSinceYouWereHere(
  activity: readonly PlcActivityEvent[],
  lastSeenAt: number | null
): { since: PlcActivityEvent[]; older: PlcActivityEvent[] } {
  const since: PlcActivityEvent[] = [];
  const older: PlcActivityEvent[] = [];
  for (const event of activity) {
    if (lastSeenAt == null || event.createdAt > lastSeenAt) {
      since.push(event);
    } else {
      older.push(event);
    }
  }
  return { since, older };
}
