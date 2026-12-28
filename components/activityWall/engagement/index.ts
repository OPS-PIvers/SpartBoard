import React from 'react';
import type { ActivityWallSubmission } from '@/types';
import {
  EngagementFooter,
  type EngagementFooterProps,
} from './EngagementFooter';
import { ANONYMOUS_PARTICIPANT_LABEL } from './participantLabel';
import { EMPTY_LIKE_INFO, type WallEngagement } from './useWallEngagement';

export { EngagementFooter } from './EngagementFooter';
export type { EngagementFooterProps } from './EngagementFooter';
export { useWallEngagement } from './useWallEngagement';
export type {
  EngagementFlags,
  LikeInfo,
  PostCommentInput,
  WallEngagement,
} from './useWallEngagement';

export interface MakeEngagementFooterOptions extends Pick<
  EngagementFooterProps,
  | 'viewerUid'
  | 'canWrite'
  | 'flags'
  | 'identificationMode'
  | 'participantLabel'
  | 'showNames'
> {
  engagement: WallEngagement;
}

export type RenderEngagementFooter = (
  submission: ActivityWallSubmission
) => React.ReactNode;

export const makeEngagementFooter = ({
  viewerUid,
  canWrite,
  flags,
  identificationMode,
  participantLabel: viewerLabel,
  showNames,
  engagement,
}: MakeEngagementFooterOptions): RenderEngagementFooter | undefined => {
  if (!flags.allowLikes && !flags.allowComments) return undefined;
  const participantLabel = showNames
    ? viewerLabel
    : ANONYMOUS_PARTICIPANT_LABEL;
  return function renderEngagementFooter(submission) {
    return React.createElement(EngagementFooter, {
      submission,
      viewerUid,
      canWrite,
      flags,
      identificationMode,
      participantLabel,
      showNames,
      likeInfo: engagement.likeIndex.get(submission.id) ?? EMPTY_LIKE_INFO,
      comments: engagement.commentsBySubmission.get(submission.id) ?? [],
      onToggleLike: engagement.toggleLike,
      onPostComment: engagement.postComment,
    });
  };
};
