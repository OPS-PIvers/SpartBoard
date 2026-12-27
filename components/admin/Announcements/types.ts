import { Announcement } from '@/types';
import type { DismissalUnit } from '@/components/admin/Announcements/dismissalDuration';

export interface AnnouncementFormData extends Pick<
  Announcement,
  | 'name'
  | 'widgetType'
  | 'widgetConfig'
  | 'widgetSize'
  | 'maximized'
  | 'activationType'
  | 'dismissalType'
  | 'targetBuildings'
> {
  scheduledActivationDate: string;
  scheduledActivationTime: string;
  autoDeactivateEnabled: boolean;
  scheduledEndDate: string;
  scheduledEndTime: string;
  scheduledDismissalTime: string;
  dismissalDurationSeconds: number;
  dismissalDurationUnit: DismissalUnit;
  targetUsers: string[];
}

export type EmbedTab = 'url' | 'code' | 'record' | 'live';
