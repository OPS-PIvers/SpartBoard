import React from 'react';
import { useTranslation } from 'react-i18next';
import { GraduationCap, MoreVertical, Pencil } from 'lucide-react';

import type { ClassRoster } from '@/types';
import { OverflowMenu } from '@/components/common/OverflowMenu';
import { classActionItems, classNeedsBackfill } from './classActionItems';
import { tourFieldAttr } from '@/config/tourAnchors';

import { TextLinkButton } from '@/components/common/TextLinkButton';
import { SectionLabel } from '@/components/common/SectionLabel';
interface SidebarClassRowProps {
  roster: ClassRoster;
  classLinkEnabled: boolean;
  rowKey: string;
  onEdit: () => void;
  onSyncClassLink: () => void;
  onLinkClassroom: () => void;
  /** Absent when the class has no student page or the feature is off. */
  onViewStudentPage?: () => void;
  onDelete: () => void;
  /** Absent unless the support-staff flag is on and the class comes from ClassLink. */
  onSupportStaff?: () => void;
  /** Admin-added support staff waiting on this teacher, or new since they last opened the dialog. */
  supportStaffNote?: 'waiting' | 'new';
  /** A section of a linked Course: syncing and the student page move to the Course menu. */
  inCourse?: boolean;
}

// Divider-row layout for My Classes: the name wraps instead of truncating.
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
  // Pre-metadata ClassLink rosters need a re-sync before student SSO sees them.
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

  return (
    <li className="flex items-center gap-1 py-2 px-2 transition-colors hover:bg-slate-50">
      <div className="flex-1 min-w-0 py-1">
        <div className="text-sm font-bold leading-snug text-slate-800 wrap-anywhere">
          {r.name}
        </div>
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
      <button
        type="button"
        onClick={onEdit}
        {...tourFieldAttr('classes.edit-roster', 'classes', rowKey)}
        className="shrink-0 p-1.5 text-slate-400 hover:text-brand-blue-primary hover:bg-brand-blue-lighter rounded-lg transition-colors"
        title={t('sidebar.classes.edit', { defaultValue: 'Edit Class' })}
        aria-label={t('sidebar.classes.edit', { defaultValue: 'Edit Class' })}
      >
        <Pencil className="w-4 h-4" />
      </button>
      <div className="shrink-0">
        <OverflowMenu
          items={items}
          ariaLabel={`${t('sidebar.classes.actionsMenuFor', {
            defaultValue: 'Class actions for {{name}}',
            name: r.name,
          })}${
            classLinkEnabled && needsBackfill
              ? `, ${t('sidebar.classes.linkClassLink', { defaultValue: 'Link to ClassLink class' })}`
              : ''
          }`}
          triggerTitle={t('sidebar.classes.actionsMenu', {
            defaultValue: 'Class actions',
          })}
          triggerAnchor={tourFieldAttr(
            'classes.row-actions',
            'classes',
            rowKey
          )}
          triggerClassName="p-1.5 rounded-lg text-slate-400 hover:text-brand-blue-primary hover:bg-brand-blue-lighter"
          triggerContent={
            <span className="relative flex">
              <MoreVertical className="w-4 h-4" />
              {classLinkEnabled && needsBackfill && (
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
