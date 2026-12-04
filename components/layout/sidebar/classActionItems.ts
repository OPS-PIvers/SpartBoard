import type { TFunction } from 'i18next';
import {
  GraduationCap,
  HandHeart,
  RefreshCw,
  ScanEye,
  Trash2,
} from 'lucide-react';
import type { ClassRoster } from '@/types';
import type { OverflowMenuItem } from '@/components/common/OverflowMenu';
import { tourFieldAttr } from '@/config/tourAnchors';

export const classNeedsBackfill = (r: ClassRoster): boolean =>
  !r.classlinkClassId && r.students.some((s) => s.classLinkSourcedId);

export interface ClassActionArgs {
  roster: ClassRoster;
  classLinkEnabled: boolean;
  /** Sidebar row key for tour anchors; the Edit Class page tags its menu itself. */
  rowKey?: string;
  onSyncClassLink: () => void;
  onLinkClassroom: () => void;
  onViewStudentPage?: () => void;
  onDelete: () => void;
  onSupportStaff?: () => void;
  inCourse?: boolean;
}

/** The class actions menu rows, shared by the My Classes row and the Edit Class page header. */
export function classActionItems(
  t: TFunction,
  a: ClassActionArgs
): OverflowMenuItem[] {
  const r = a.roster;
  const needsBackfill = classNeedsBackfill(r);

  // A Course section only needs the picker until it has its own ClassLink class.
  const showClassLink = !a.inCourse || !r.classlinkClassId;
  const items: OverflowMenuItem[] = [];
  if (a.classLinkEnabled && showClassLink) {
    items.push({
      id: 'sync-classlink',
      label:
        needsBackfill || a.inCourse
          ? t('sidebar.classes.linkClassLink', {
              defaultValue: 'Link to ClassLink class',
            })
          : t('sidebar.classes.syncClassLink', {
              defaultValue: 'Sync with ClassLink',
            }),
      icon: RefreshCw,
      onClick: a.onSyncClassLink,
      anchor: a.rowKey
        ? tourFieldAttr('classes.sync-classlink', 'classes', a.rowKey)
        : undefined,
    });
  }
  if (a.classLinkEnabled) {
    items.push({
      id: 'link-classroom',
      label: r.googleClassroomCourseId
        ? t('sidebar.classes.changeGoogleClassroomLink', {
            defaultValue: 'Change Google Classroom link',
          })
        : t('sidebar.classes.linkGoogleClassroom.button', {
            defaultValue: 'Link to Google Classroom',
          }),
      icon: GraduationCap,
      onClick: a.onLinkClassroom,
      anchor: a.rowKey
        ? tourFieldAttr('classes.link-classroom', 'classes', a.rowKey)
        : undefined,
    });
  }
  if (a.onViewStudentPage && !a.inCourse) {
    items.push({
      id: 'view-student-page',
      label: t('sidebar.classes.viewStudentPage', {
        defaultValue: 'View Student Page',
      }),
      icon: ScanEye,
      onClick: a.onViewStudentPage,
      anchor: a.rowKey
        ? tourFieldAttr('classes.view-student-page', 'classes', a.rowKey)
        : undefined,
    });
  }
  if (a.onSupportStaff) {
    items.push({
      id: 'support-staff',
      label: t('sidebar.classes.supportStaff', {
        defaultValue: 'Support staff',
      }),
      icon: HandHeart,
      onClick: a.onSupportStaff,
      anchor: a.rowKey
        ? tourFieldAttr('classes.support-staff', 'classes', a.rowKey)
        : undefined,
    });
  }
  items.push({
    id: 'delete',
    label: t('sidebar.classes.delete', { defaultValue: 'Delete Class' }),
    icon: Trash2,
    destructive: true,
    onClick: a.onDelete,
    anchor: a.rowKey
      ? tourFieldAttr('classes.delete-roster', 'classes', a.rowKey)
      : undefined,
  });
  return items;
}
