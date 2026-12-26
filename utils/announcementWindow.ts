import type { Announcement } from '@/types';
import { combineDateAndTime } from '@/utils/localDate';

export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

export function isWithinActiveWindow(a: Announcement, nowMs: number): boolean {
  if (!a.isActive) return false;

  const endMs = combineDateAndTime(a.scheduledEndDate, a.scheduledEndTime);
  if (endMs != null && nowMs >= endMs) return false;

  if (a.activationType !== 'scheduled') return true;

  if (a.scheduledActivationDate && a.scheduledActivationTime) {
    const startMs = combineDateAndTime(
      a.scheduledActivationDate,
      a.scheduledActivationTime
    );
    if (startMs == null) return false;
    return nowMs >= startMs;
  }
  if (!a.scheduledActivationTime) return false;
  const now = new Date(nowMs);
  const nowMins = now.getHours() * 60 + now.getMinutes();
  return nowMins >= timeToMinutes(a.scheduledActivationTime);
}

export type AnnouncementLiveStatus =
  'inactive' | 'scheduled' | 'active' | 'expired';

export function getAnnouncementLiveStatus(
  a: Announcement,
  nowMs: number
): AnnouncementLiveStatus {
  if (!a.isActive) return 'inactive';

  const endMs = combineDateAndTime(a.scheduledEndDate, a.scheduledEndTime);
  if (endMs != null && nowMs >= endMs) return 'expired';

  if (!isWithinActiveWindow(a, nowMs)) return 'scheduled';

  return 'active';
}
