import type { TFunction } from 'i18next';
import type { SupportStaffLogRow } from '@/functions/src/shared/supportStaff';

export interface SupportStaffLogNames {
  actor: string;
  staff: string;
  student: string;
}

export function supportStaffLogLine(
  t: TFunction,
  row: Pick<SupportStaffLogRow, 'action' | 'actorEmail' | 'staffEmail'> &
    Partial<Pick<SupportStaffLogRow, 'detail'>>,
  vars: SupportStaffLogNames
): string {
  switch (row.action) {
    case 'grant-added':
      return t('supportStaff.log.added', {
        defaultValue: '{{actor}} added {{staff}} for {{student}}.',
        ...vars,
      });
    case 'grant-removed':
      return t('supportStaff.log.removed', {
        defaultValue: '{{actor}} removed {{staff}} from {{student}}.',
        ...vars,
      });
    case 'grant-approved':
      return t('supportStaff.log.approved', {
        defaultValue: '{{actor}} approved {{staff}} for {{student}}.',
        ...vars,
      });
    case 'grant-declined':
      if (row.actorEmail === row.staffEmail)
        return t('supportStaff.log.left', {
          defaultValue: '{{staff}} removed themselves from {{student}}.',
          ...vars,
        });
      return t('supportStaff.log.declined', {
        defaultValue: '{{actor}} declined {{staff}} for {{student}}.',
        ...vars,
      });
    case 'accommodations-changed':
      return t('supportStaff.log.accommodations', {
        defaultValue: '{{actor}} changed accommodations for {{student}}.',
        ...vars,
      });
    case 'student-version-saved':
      return t('supportStaff.log.versionSaved', {
        defaultValue: '{{actor}} saved a Student version for {{student}}.',
        ...vars,
      });
    case 'student-version-chosen':
      return t('supportStaff.log.versionChosen', {
        defaultValue: '{{actor}} selected a Student version for {{student}}.',
        ...vars,
      });
    case 'student-version-removed':
      return t('supportStaff.log.versionRemoved', {
        defaultValue: '{{actor}} removed a Student version for {{student}}.',
        ...vars,
      });
    case 'note-written':
      if (row.detail?.reply === true)
        return t('supportStaff.log.noteReply', {
          defaultValue: '{{actor}} replied to a note about {{student}}.',
          ...vars,
        });
      return t('supportStaff.log.note', {
        defaultValue: '{{actor}} wrote a note about {{student}}.',
        ...vars,
      });
    case 'note-edited':
      return t('supportStaff.log.noteEdited', {
        defaultValue: '{{actor}} changed a note about {{student}}.',
        ...vars,
      });
    case 'note-deleted':
      if (row.detail?.reply === true)
        return t('supportStaff.log.noteReplyDeleted', {
          defaultValue: '{{actor}} deleted a reply about {{student}}.',
          ...vars,
        });
      return t('supportStaff.log.noteDeleted', {
        defaultValue: '{{actor}} deleted a note about {{student}}.',
        ...vars,
      });
    case 'run-reopen':
      return t('supportStaff.log.runReopen', {
        defaultValue: '{{actor}} reopened an assignment for {{student}}.',
        ...vars,
      });
    case 'run-unlock':
      return t('supportStaff.log.runUnlock', {
        defaultValue: '{{actor}} unlocked an attempt for {{student}}.',
        ...vars,
      });
    case 'run-pause':
      return t('supportStaff.log.runPause', {
        defaultValue: '{{actor}} paused an attempt for {{student}}.',
        ...vars,
      });
    case 'run-resume':
      return t('supportStaff.log.runResume', {
        defaultValue: '{{actor}} resumed an attempt for {{student}}.',
        ...vars,
      });
    case 'run-end':
      return t('supportStaff.log.runEnd', {
        defaultValue: '{{actor}} submitted an assignment for {{student}}.',
        ...vars,
      });
    case 'run-add-time':
      return t('supportStaff.log.runAddTime', {
        defaultValue: '{{actor}} added time for {{student}}.',
        ...vars,
      });
    case 'run-paper-copy':
      return t('supportStaff.log.runPaperCopy', {
        defaultValue: '{{actor}} printed a paper copy for {{student}}.',
        ...vars,
      });
    case 'run-start':
      return t('supportStaff.log.runStart', {
        defaultValue: '{{actor}} started a quiz for {{student}}.',
        ...vars,
      });
    case 'start-hold-changed':
      if (row.detail?.on === false)
        return t('supportStaff.log.startHoldOff', {
          defaultValue:
            '{{actor}} turned off tests with Support staff for {{student}}.',
          ...vars,
        });
      return t('supportStaff.log.startHoldOn', {
        defaultValue:
          '{{actor}} set {{student}} to take tests with Support staff.',
        ...vars,
      });
    default:
      return vars.actor;
  }
}
