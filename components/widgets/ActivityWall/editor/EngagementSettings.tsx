import React from 'react';
import { tourAttr } from '@/config/tourAnchors';
import { ToggleRow } from '@/components/common/ToggleRow';

interface EngagementSettingsProps {
  allowLikes: boolean;
  allowComments: boolean;
  allowCommentResponses: boolean;
  widgetId: string;
  widgetType: string;
  onChange: (patch: {
    allowLikes?: boolean;
    allowComments?: boolean;
    allowCommentResponses?: boolean;
  }) => void;
}

/** Likes, comments, and replies — shared by the student page and the public gallery. */
export const EngagementSettings: React.FC<EngagementSettingsProps> = ({
  allowLikes,
  allowComments,
  allowCommentResponses,
  widgetId,
  widgetType,
  onChange,
}) => (
  <div className="divide-y divide-slate-200/70">
    <ToggleRow
      className="py-2.5"
      labelClassName="text-sm font-semibold text-slate-700"
      label="Allow likes"
      checked={allowLikes}
      onChange={(next) => onChange({ allowLikes: next })}
      anchor={tourAttr('activity-wall-editor.likes', widgetId, widgetType)}
    />
    <ToggleRow
      className="py-2.5"
      labelClassName="text-sm font-semibold text-slate-700"
      label="Allow comments"
      hint="Signed-in viewers only."
      checked={allowComments}
      onChange={(next) =>
        onChange(
          next
            ? { allowComments: true }
            : { allowComments: false, allowCommentResponses: false }
        )
      }
      anchor={tourAttr('activity-wall-editor.comments', widgetId, widgetType)}
    />
    <ToggleRow
      className="py-2.5"
      labelClassName="text-sm font-semibold text-slate-700"
      label="Allow comment replies"
      checked={allowComments && allowCommentResponses}
      disabled={!allowComments}
      onChange={(next) => onChange({ allowCommentResponses: next })}
      anchor={tourAttr('activity-wall-editor.replies', widgetId, widgetType)}
    />
  </div>
);
