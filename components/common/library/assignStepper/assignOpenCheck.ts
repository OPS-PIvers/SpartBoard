import { useContext, useState } from 'react';
import { LibraryPageChromeContext } from '@/components/common/library/LibraryPageChromeContext';
import { AuthContext } from '@/context/AuthContextValue';
import type { ClassRoster } from '@/types';
import {
  findOpenAssignmentClasses,
  type OpenAssignmentClasses,
  type OpenAssignmentInput,
} from '@/utils/openAssignmentClasses';

export type AssignOpenChoice = 'join' | 'new';

export interface AssignOpenElsewhere {
  ids: ReadonlySet<string>;
  names: readonly string[];
  join?: {
    targetNames: readonly string[];
    value: AssignOpenChoice;
    onChange: (next: AssignOpenChoice) => void;
  };
}

export interface AssignLiveEdit {
  onEdit?: (assignmentId: string) => void;
  editLabel?: string;
  noun: string;
}

export const listNames = (names: readonly string[]): string =>
  names.length <= 1
    ? (names[0] ?? '')
    : names.length === 2
      ? `${names[0]} and ${names[1]}`
      : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

export interface AssignLiveAlertValue {
  noun: string;
  editLabel?: string;
  classes: readonly { id: string; name: string; assignmentId: string }[];
  onEdit: (assignmentId: string) => void;
  onNewCopy: () => void;
}

export interface AssignOpenCheck {
  liveAlert?: AssignLiveAlertValue;
  checklist: AssignOpenElsewhere | undefined;
  joining: boolean;
  joinTarget: OpenAssignmentClasses['joinTarget'];
  classIds: string[];
  pickedOpen: boolean;
}

export const ALREADY_ASSIGNED_REASON = 'Already assigned to a picked class.';

export interface AssignOpenProps {
  openAssignments?: readonly OpenAssignmentInput[] | null;
  onAddToOpen?: (assignmentId: string, rosterIds: string[]) => Promise<void>;
  onEditOpen?: (assignmentId: string) => void;
}

export function useAssignOpenCheck(
  assignments: readonly OpenAssignmentInput[] | null | undefined,
  rosters: readonly ClassRoster[],
  picked: {
    classIds: readonly string[];
    studentsByClass?: Record<string, readonly unknown[] | undefined>;
  },
  kind?: string,
  edit?: AssignLiveEdit
): AssignOpenCheck {
  const libraryPage = useContext(LibraryPageChromeContext);
  const orgId = useContext(AuthContext)?.orgId ?? null;
  const onEdit = edit?.onEdit ?? libraryPage?.openAssignment;
  const live =
    edit && onEdit
      ? { ...edit, onEdit, ...(edit.onEdit ? {} : { editLabel: 'Open' }) }
      : undefined;
  const pickedClassIds = picked.classIds;
  const wholeClasses = !Object.values(picked.studentsByClass ?? {}).some(
    (list) => (list?.length ?? 0) > 0
  );
  const [choice, setChoice] = useState<AssignOpenChoice>('join');
  const [newCopy, setNewCopy] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const found = assignments
    ? findOpenAssignmentClasses(assignments, rosters, openedAt, kind, orgId)
    : null;
  const open = live && newCopy ? null : found;
  const classIds = open
    ? pickedClassIds.filter((id) => !open.ids.has(id))
    : [...pickedClassIds];
  const pickedOpen = classIds.length !== pickedClassIds.length;
  if (!open || open.ids.size === 0)
    return {
      checklist: undefined,
      joining: false,
      joinTarget: null,
      classIds,
      pickedOpen,
    };
  const target =
    wholeClasses &&
    open.joinTarget &&
    !classIds.some((id) => open.joinTarget?.rosterIds.includes(id))
      ? open.joinTarget
      : null;
  const joining = !!target && classIds.length > 0 && choice === 'join';
  const liveClasses = live
    ? rosters.flatMap((r) => {
        const assignmentId = open.assignmentByClass.get(r.id);
        const before = assignments?.some(
          (a) => a.id === assignmentId && a.createdAt <= openedAt
        );
        return assignmentId && before
          ? [{ id: r.id, name: r.name, assignmentId }]
          : [];
      })
    : [];
  const liveAlert: AssignLiveAlertValue | undefined =
    live && liveClasses.length > 0
      ? {
          noun: live.noun,
          ...(live.editLabel ? { editLabel: live.editLabel } : {}),
          classes: liveClasses,
          onEdit: live.onEdit,
          onNewCopy: () => setNewCopy(true),
        }
      : undefined;
  return {
    ...(liveAlert ? { liveAlert } : {}),
    checklist: {
      ids: open.ids,
      names: open.names,
      ...(target
        ? {
            join: {
              targetNames: target.names,
              value: choice,
              onChange: setChoice,
            },
          }
        : {}),
    },
    joining,
    joinTarget: joining ? target : null,
    classIds,
    pickedOpen,
  };
}
