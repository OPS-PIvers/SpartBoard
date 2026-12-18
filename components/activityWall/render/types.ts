import type { ReactNode } from 'react';
import type { WallCardStyle, WallImageSize } from './imageSize';
import type {
  ActivityWallAppearance,
  ActivityWallSession,
  ActivityWallSubmission,
} from '@/types';

export type WallRenderMode = 'widget' | 'gallery' | 'teacher' | 'student';

export interface WallPlacement {
  sectionId?: string;
  cellKey?: string;
  order?: number;
  lat?: number;
  lng?: number;
}

export interface WallMovePatch {
  sectionId?: string | null;
  cellKey?: string | null;
  order?: number;
}

export interface WallRenderActions {
  onMove?: (submissionId: string, patch: WallMovePatch) => void;
  onPin?: (submissionId: string, pinned: boolean) => void;
  onEdit?: (submissionId: string) => void;
  onDelete?: (submissionId: string) => void;
  onApprove?: (submissionId: string) => void;
  onReject?: (submissionId: string) => void;
  onAddAt?: (placement: WallPlacement) => void;
  viewerUid?: string;
  onMediaError?: (submission: ActivityWallSubmission) => void;
  onToggleTimelineDates?: (hidden: boolean) => void;
  tourWidgetId?: string;
  renderFooter?: (submission: ActivityWallSubmission) => ReactNode;
}

export interface WallRenderProps extends WallRenderActions {
  session: ActivityWallSession;
  submissions: ActivityWallSubmission[];
  mode: WallRenderMode;
  appearance?: ActivityWallAppearance;
  showNames: boolean;
  imageSize?: WallImageSize;
  cardStyle?: WallCardStyle;
}
