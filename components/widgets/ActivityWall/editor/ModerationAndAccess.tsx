import React from 'react';
import type { ClassLinkClass } from '@/types';
import { formatClassLinkClassLabel } from '@/components/common/AssignClassPicker.helpers';
import { tourAttr } from '@/config/tourAnchors';
import { ToggleRow } from '@/components/common/ToggleRow';
import { Checkbox } from '@/components/common/Checkbox';

interface ModerationAndAccessProps {
  moderationEnabled: boolean;
  allowGuests: boolean;
  showNames: boolean;
  studentsCanSeePosts: boolean;
  classIds: string[];
  classLock?: { locked: string[]; canAdd: boolean };
  classes: ClassLinkClass[];
  widgetId: string;
  widgetType: string;
  onChange: (patch: {
    moderationEnabled?: boolean;
    allowGuests?: boolean;
    showNames?: boolean;
    studentsCanSeePosts?: boolean;
    classIds?: string[];
  }) => void;
}

/** Moderation, guest access, attribution, and ClassLink targeting. */
export const ModerationAndAccess: React.FC<ModerationAndAccessProps> = ({
  moderationEnabled,
  allowGuests,
  showNames,
  studentsCanSeePosts,
  classIds,
  classLock,
  classes,
  widgetId,
  widgetType,
  onChange,
}) => (
  <div className="space-y-2">
    <div className="divide-y divide-slate-200/70">
      <ToggleRow
        className="py-2.5"
        labelClassName="text-sm font-semibold text-slate-700"
        label="Require moderation"
        hint="Posts wait for your approval before anyone sees them."
        checked={moderationEnabled}
        onChange={(next) => onChange({ moderationEnabled: next })}
        anchor={tourAttr(
          'activity-wall-editor.moderation',
          widgetId,
          widgetType
        )}
      />
      <ToggleRow
        className="py-2.5"
        labelClassName="text-sm font-semibold text-slate-700"
        label="Allow guests"
        hint="Anyone with the link may post without signing in."
        checked={allowGuests}
        onChange={(next) => onChange({ allowGuests: next })}
        anchor={tourAttr('activity-wall-editor.guests', widgetId, widgetType)}
      />
      <ToggleRow
        className="py-2.5"
        labelClassName="text-sm font-semibold text-slate-700"
        label="Show names"
        checked={showNames}
        onChange={(next) => onChange({ showNames: next })}
        anchor={tourAttr(
          'activity-wall-editor.show-names',
          widgetId,
          widgetType
        )}
      />
      <ToggleRow
        className="py-2.5"
        labelClassName="text-sm font-semibold text-slate-700"
        label="Students can see posts"
        hint="Turn off to hide everyone's posts until you reveal the wall."
        checked={studentsCanSeePosts}
        onChange={(next) => onChange({ studentsCanSeePosts: next })}
        anchor={tourAttr(
          'activity-wall-editor.student-view',
          widgetId,
          widgetType
        )}
      />
    </div>

    {classes.length > 0 && (
      <fieldset
        {...tourAttr(
          'activity-wall-editor.target-classes',
          widgetId,
          widgetType
        )}
        className="rounded-xl border border-slate-200 bg-white px-3 py-2.5"
      >
        <legend className="text-sm font-semibold text-slate-700">
          Target classes
        </legend>
        <p className="mb-2 text-xs text-slate-600">
          Students in the selected classes see this wall in their assignments.
          Leave all off to share by link only.
        </p>
        <div className="max-h-40 space-y-1 overflow-y-auto pb-1">
          {classes.map((cls) => {
            const checked = classIds.includes(cls.sourcedId);
            const locked = classLock
              ? checked
                ? classLock.locked.includes(cls.sourcedId)
                : !classLock.canAdd
              : false;
            return (
              <label
                key={cls.sourcedId}
                className="flex items-center gap-2 text-sm text-slate-700"
              >
                {/* no-tour-anchor: one checkbox per class row */}
                <Checkbox
                  checked={checked}
                  disabled={locked}
                  onChange={() =>
                    onChange({
                      classIds: checked
                        ? classIds.filter((id) => id !== cls.sourcedId)
                        : [...classIds, cls.sourcedId],
                    })
                  }
                />
                {formatClassLinkClassLabel(cls)}
              </label>
            );
          })}
        </div>
      </fieldset>
    )}
  </div>
);
