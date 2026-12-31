import React from 'react';
import { useTranslation } from 'react-i18next';
import { GraduationCap, MoreVertical, Pencil } from 'lucide-react';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import {
  classActionItems,
  classNeedsBackfill,
  type ClassActionArgs,
} from './classActionItems';
import { tourFieldAttr } from '@/config/tourAnchors';
import {
  ROW_OPEN_INNER_CONTROLS,
  ROW_OPEN_STRETCH,
  openOnRowClick,
} from '@/components/common/rowOpen';

import { TextLinkButton } from '@/components/common/TextLinkButton';
import { SectionLabel } from '@/components/common/SectionLabel';
import { IconButton } from '@/components/common/IconButton';
interface SidebarClassRowProps extends Pick<
  ClassActionArgs,
  | 'roster'
  | 'classLinkEnabled'
  | 'onSyncClassLink'
  | 'onLinkClassroom'
  | 'onViewStudentPage'
  | 'onDelete'
  | 'onSupportStaff'
  | 'inCourse'
> {
  rowKey: string;
  onEdit: () => void;
  supportStaffNote?: 'waiting' | 'new';
}

export const SidebarClassRow: React.FC<SidebarClassRowProps> = ({
  roster: r,
  classLinkEnabled,
  rowKey,
  onEdit,
  onSyncClassLink,
  onLinkClassroom,
  onViewStudentPage,
  onDelete,
  onSupportStaff,
  supportStaffNote,
  inCourse = false,
}) => {
  const { t } = useTranslation();
  const needsBackfill = classNeedsBackfill(r);
  const items = classActionItems(t, {
    roster: r,
    classLinkEnabled,
    rowKey,
    onSyncClassLink,
    onLinkClassroom,
    onViewStudentPage,
    onDelete,
    onSupportStaff,
    inCourse,
  });

  const showsBackfill = classLinkEnabled && needsBackfill;

  return (
    <li className="relative flex cursor-pointer items-center gap-1 py-2 px-2 transition-colors hover:bg-slate-50">
      <div className="flex-1 min-w-0 py-1">
        {/* no-tour-anchor: same action as the pencil, which keeps classes.edit-roster */}
        <button
          type="button"
          onClick={onEdit}
          className={`block w-full rounded-sm text-left text-sm font-bold leading-snug text-slate-800 wrap-anywhere focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/40 ${ROW_OPEN_STRETCH}`}
        >
          {r.name}
        </button>
        <div
          className={ROW_OPEN_INNER_CONTROLS}
          onClick={openOnRowClick(onEdit)}
        >
          {r.loadError ? (
            <div
              className="text-xxs font-semibold text-red-500 uppercase tracking-widest"
              title={r.loadError}
            >
              {t('sidebar.classes.loadFailed', {
                defaultValue: 'Failed to load',
              })}
            </div>
          ) : (
            <SectionLabel
              as="div"
              weight="semibold"
              tone="faint"
              block={false}
              className="flex items-center gap-1.5"
            >
              {t('sidebar.classes.studentCount', {
                count: r.students.length,
                defaultValue: '{{count}} Student',
                defaultValue_other: '{{count}} Students',
              })}
              {classLinkEnabled && r.googleClassroomCourseId && (
                <span
                  className="flex text-emerald-600"
                  title={t('sidebar.classes.linkedGoogleClassroom', {
                    defaultValue: 'Linked to Google Classroom',
                  })}
                >
                  <GraduationCap className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="sr-only">
                    {t('sidebar.classes.linkedGoogleClassroom', {
                      defaultValue: 'Linked to Google Classroom',
                    })}
                  </span>
                </span>
              )}
            </SectionLabel>
          )}
          {supportStaffNote && onSupportStaff && (
            <TextLinkButton
              onClick={onSupportStaff}
              anchor={tourFieldAttr(
                'classes.support-staff-note',
                'classes',
                rowKey
              )}
              tone="brand"
              underline
              className="mt-0.5 text-left"
            >
              {supportStaffNote === 'waiting'
                ? t('sidebar.classes.supportStaffWaiting', {
                    defaultValue: 'Support staff waiting for you',
                  })
                : t('sidebar.classes.supportStaffNew', {
                    defaultValue: 'New support staff',
                  })}
            </TextLinkButton>
          )}
        </div>
      </div>
      <IconButton
        icon={<Pencil className="w-4 h-4" />}
        label={t('sidebar.classes.edit', { defaultValue: 'Edit Class' })}
        variant="brand-hover"
        size="sm"
        shape="square"
        className="relative z-10 shrink-0"
        onClick={onEdit}
        {...tourFieldAttr('classes.edit-roster', 'classes', rowKey)}
      />
      <div className={`shrink-0 ${ROW_OPEN_INNER_CONTROLS}`}>
        <OverflowMenu
          items={items}
          ariaLabel={
            showsBackfill
              ? t('sidebar.classes.actionsMenuForNotLinked', {
                  defaultValue:
                    'Class actions for {{name}} (not linked to ClassLink)',
                  name: r.name,
                })
              : t('sidebar.classes.actionsMenuFor', {
                  defaultValue: 'Class actions for {{name}}',
                  name: r.name,
                })
          }
          triggerTitle={
            showsBackfill
              ? t('sidebar.classes.actionsMenuNotLinked', {
                  defaultValue: 'Class actions (not linked to ClassLink)',
                })
              : t('sidebar.classes.actionsMenu', {
                  defaultValue: 'Class actions',
                })
          }
          triggerAnchor={tourFieldAttr(
            'classes.row-actions',
            'classes',
            rowKey
          )}
          triggerClassName="p-1.5 rounded-lg text-slate-400 hover:text-brand-blue-primary hover:bg-brand-blue-lighter"
          triggerContent={
            <span className="relative flex">
              <MoreVertical className="w-4 h-4" />
              {showsBackfill && (
                <span
                  aria-hidden="true"
                  className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-amber-500"
                />
              )}
            </span>
          }
        />
      </div>
    </li>
  );
};
