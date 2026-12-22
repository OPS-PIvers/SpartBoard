import React from 'react';
import { type QuizAssignment } from '@/types';
import {
  EyeOff,
  Send,
  Settings as SettingsIcon,
  Share2,
  Trash2,
  Users2,
} from 'lucide-react';
import {
  AssignmentPageViews,
  type AssignmentPageView,
} from '@/components/common/library/assigned';
import type { LibraryMenuAction } from '@/components/common/library/types';

import type { QuizWidgetController } from '../controller/useQuizWidgetController';

export const QuizAssignmentPageBar: React.FC<{
  controller: QuizWidgetController;
  pageFor: QuizAssignment;
  current: AssignmentPageView;
}> = ({ controller, pageFor, current }) => {
  const { widget, config, plcs, updateWidget, showConfirm, backToLibrary } =
    controller;
  const { setEditingAssignment } = controller.settings;
  const { linkShare, archiveActions } = controller.actions;
  const { deleteQuizAssignment } = archiveActions;
  const { requestPublishScores, onUnpublishScores } = controller.publish;
  const { setSharePlcResultsTarget, handleStopSharingPlc } =
    controller.plcShare;
  const pageMenu = (a: QuizAssignment): LibraryMenuAction[] => {
    const published = !!a.scoreVisibility && a.scoreVisibility !== 'none';
    const items: LibraryMenuAction[] = [
      {
        id: 'settings',
        label: 'Settings',
        icon: SettingsIcon,
        onClick: () => setEditingAssignment(a),
      },
      {
        id: 'share',
        label: 'Share',
        icon: Share2,
        onClick: () => void linkShare.onArchiveShare(a),
      },
      {
        id: 'publish-scores',
        label: published ? 'Publish settings' : 'Publish scores',
        icon: Send,
        onClick: () => requestPublishScores(a),
      },
    ];
    if (published)
      items.push({
        id: 'unpublish-scores',
        label: 'Unpublish scores',
        icon: EyeOff,
        onClick: async () => {
          const ok = await showConfirm(
            'Students will no longer be able to see their scores or responses. You can republish anytime.',
            {
              title: 'Unpublish scores',
              variant: 'danger',
              confirmLabel: 'Unpublish',
            }
          );
          if (ok) await onUnpublishScores(a);
        },
      });
    if (a.plc)
      items.push({
        id: 'stop-sharing-plc',
        label: `Stop sharing with ${a.plc.name}`,
        icon: Users2,
        onClick: () => void handleStopSharingPlc(a),
      });
    else if (plcs.length > 0)
      items.push({
        id: 'share-plc-results',
        label: 'Share results with PLC',
        icon: Users2,
        onClick: () => setSharePlcResultsTarget(a),
      });
    items.push({
      id: 'delete',
      label: 'Delete',
      icon: Trash2,
      destructive: true,
      onClick: async () => {
        const ok = await showConfirm(
          'Delete this assignment and all responses? This cannot be undone.',
          {
            title: 'Delete Assignment',
            variant: 'danger',
            confirmLabel: 'Delete',
          }
        );
        if (!ok) return;
        if (await deleteQuizAssignment(a)) backToLibrary();
      },
    });
    return items;
  };
  return (
    <AssignmentPageViews
      view={current}
      onView={(next) => {
        if (next === current) return;
        updateWidget(widget.id, {
          config: {
            ...config,
            view: next === 'students' ? 'monitor' : 'results',
            activeLiveSessionCode: pageFor.code,
          },
        });
      }}
      menuActions={pageMenu(pageFor)}
      tourWidgetType="quiz"
    />
  );
};
