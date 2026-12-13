// Shared state for the Assign dialog's check for classes that already have the item open.
import { useContext, useState } from 'react';
import { AuthContext } from '@/context/AuthContextValue';
import { LibraryPageChromeContext } from '@/components/common/library/LibraryPageChromeContext';
import type { ClassRoster } from '@/types';
import {
  findOpenAssignmentClasses,
  type OpenAssignmentClasses,
  type OpenAssignmentInput,
} from '@/utils/openAssignmentClasses';

export type AssignOpenChoice = 'join' | 'new';

export interface AssignOpenElsewhere {
  /** Class ids this item is already open for; they can't be picked again. */
  ids: ReadonlySet<string>;
  /** Names of those classes, in list order. */
  names: readonly string[];
  /** Offered once a new class is picked: add it to the open assignment instead. */
  join?: {
    targetNames: readonly string[];
    value: AssignOpenChoice;
    onChange: (next: AssignOpenChoice) => void;
  };
}

/** Opens one live assignment's own edit surface, from the already-live alert. */
export interface AssignLiveEdit {
  /** Omitted on the Library page, which opens the assignment's page instead. */
  onEdit?: (assignmentId: string) => void;
  /** The button label; Edit unless the kind has no edit surface. */
  editLabel?: string;
  /** What is being assigned, as in "This quiz is already live". */
  noun: string;
}

export const listNames = (names: readonly string[]): string =>
  names.length <= 1
    ? (names[0] ?? '')
    : names.length === 2
      ? `${names[0]} and ${names[1]}`
      : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** The already-live alert shown before Assign: Edit per live class, or a new copy. */
export interface AssignLiveAlertValue {
  noun: string;
  editLabel?: string;
  classes: readonly { id: string; name: string; assignmentId: string }[];
  onEdit: (assignmentId: string) => void;
  onNewCopy: () => void;
}

export interface AssignOpenCheck {
  /** Shown in place of the Assign dialog until the teacher picks Edit or a new copy. */
  liveAlert?: AssignLiveAlertValue;
  /** For the class list: locks open classes and shows the notice. */
  checklist: AssignOpenElsewhere | undefined;
  /** The picks go to the open assignment instead of a new one. */
  joining: boolean;
  /** The assignment they join, while `joining`. */
  joinTarget: OpenAssignmentClasses['joinTarget'];
  /** Picked classes, without any that are already open. */
  classIds: string[];
  /** A picked class is already open, so Assign waits. */
  pickedOpen: boolean;
}

export const ALREADY_ASSIGNED_REASON = 'Already assigned to a picked class.';

/** Assign's two props in the open-check props shape: the extra props for a kind's stepper. */
export interface AssignOpenProps {
  /** This item's assignments, to lock classes it is open for; omit to skip the check. */
  openAssignments?: readonly OpenAssignmentInput[] | null;
  /** Adds the picked classes to an open assignment instead of making a new one. */
  onAddToOpen?: (assignmentId: string, rosterIds: string[]) => Promise<void>;
  /** Opens a live assignment's edit surface from Assign (flag assign-live-choice). */
  onEditOpen?: (assignmentId: string) => void;
}

/** Shared state for the Assign dialog's open-class check; null `assignments` turns it off. */
export function useAssignOpenCheck(
  assignments: readonly OpenAssignmentInput[] | null | undefined,
  rosters: readonly ClassRoster[],
  picked: {
    classIds: readonly string[];
    studentsByClass?: Record<string, readonly unknown[] | undefined>;
  },
  /** The work kind or pacing being assigned; copies of another kind don't count. */
  kind?: string,
  /** With the flag on, an alert asks to edit the live assignment or assign a new copy. */
  edit?: AssignLiveEdit
): AssignOpenCheck {
  const auth = useContext(AuthContext);
  const libraryPage = useContext(LibraryPageChromeContext);
  const onEdit = edit?.onEdit ?? libraryPage?.openAssignment;
  const live =
    edit && onEdit && auth?.canAccessFeature('assign-live-choice') === true
      ? { ...edit, onEdit, ...(edit.onEdit ? {} : { editLabel: 'Open' }) }
      : undefined;
  const pickedClassIds = picked.classIds;
  // Picked students go to a new assignment; joining adds whole classes only.
  const wholeClasses = !Object.values(picked.studentsByClass ?? {}).some(
    (list) => (list?.length ?? 0) > 0
  );
  const [choice, setChoice] = useState<AssignOpenChoice>('join');
  const [newCopy, setNewCopy] = useState(false);
  // The dialog mounts per Assign, so the time it opened is the check's time.
  const [openedAt] = useState(() => Date.now());
  const found = assignments
    ? findOpenAssignmentClasses(assignments, rosters, openedAt, kind)
    : null;
  // After "Assign a new copy", live classes can be picked like any other.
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
  // A pick the open copy already targets (closed there) would change nothing by joining.
  const target =
    wholeClasses &&
    open.joinTarget &&
    !classIds.some((id) => open.joinTarget?.rosterIds.includes(id))
      ? open.joinTarget
      : null;
  const joining = !!target && classIds.length > 0 && choice === 'join';
  // Assignments made after Assign opened (its own submit) never raise the alert.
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
