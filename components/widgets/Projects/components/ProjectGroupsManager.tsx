import { TextField } from '@/components/common/TextField';
import { Button } from '@/components/common/Button';
import React, {
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useDialog } from '@/context/useDialog';
import {
  AlertTriangle,
  ArrowRightLeft,
  Plus,
  Shuffle,
  Trash2,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import type {
  ClassRoster,
  ProjectGroup,
  ProjectGroupImportEntry,
  Student,
} from '@/types';
import { Modal } from '@/components/common/Modal';
import { useClickOutside } from '@/hooks/useClickOutside';
import { useAssignmentPseudonymsMulti } from '@/hooks/useAssignmentPseudonyms';
import { tourAttr } from '@/config/tourAnchors';
import {
  NO_STUDENT_SIGN_IN_WARNING,
  PROJECT_GROUP_COLORS,
  resolveGroupColor,
  defaultGroupColor,
  groupsForClass,
  projectClassIdFor,
  rosterHasStudentSignIn,
} from '../projectSteps';
import {
  buildGroupCommit,
  canJoinGroup,
  draftFromGroups,
  memberKey,
  moveMember,
  nextGroupName,
  resolvedStudentId,
  spreadUnassigned,
  unassignedStudents,
  type DraftGroup,
  type DraftMember,
  type GroupDraftContext,
} from '../groupDraft';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Select } from '@/components/common/Select';
import { IconButton } from '@/components/common/IconButton';

const MAX_GROUPS = 32;
const MAX_MEMBERS = 40;
const DRAG_TYPE = 'application/x-spart-project-member';

interface ProjectGroupsManagerProps {
  isOpen: boolean;
  projectTitle: string;
  runId: string | null;
  orgId: string | null | undefined;
  rosters: ClassRoster[];
  groups: ProjectGroup[];
  initialRosterId?: string | null;
  onSave: (
    classId: string,
    entries: ProjectGroupImportEntry[],
    deleteGroupIds: string[]
  ) => Promise<void>;
  onClose: () => void;
}

export const ProjectGroupsManager: React.FC<ProjectGroupsManagerProps> = ({
  isOpen,
  projectTitle,
  runId,
  orgId,
  rosters,
  groups,
  initialRosterId,
  onSave,
  onClose,
}) => {
  const { showConfirm } = useDialog();
  const dirtyRef = useRef(false);
  const busyRef = useRef(false);
  const requestClose = async (): Promise<void> => {
    if (busyRef.current) return;
    if (dirtyRef.current) {
      const discard = await showConfirm(
        'You have unsaved changes. Discard them?',
        {
          title: 'Discard changes?',
          variant: 'warning',
          confirmLabel: 'Discard',
          cancelLabel: 'Keep editing',
        }
      );
      if (!discard) return;
    }
    onClose();
  };
  const [rosterId, setRosterId] = useState<string>(() => {
    const preferred = rosters.find((r) => r.id === initialRosterId);
    return preferred?.id ?? rosters[0]?.id ?? '';
  });
  const roster = rosters.find((r) => r.id === rosterId);
  const classId = projectClassIdFor(roster) ?? '';
  const classGroups = useMemo(
    () => groupsForClass(groups, classId),
    [classId, groups]
  );

  const groupCountByRoster = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of rosters) {
      const id = projectClassIdFor(r);
      counts.set(r.id, groups.filter((g) => g.classId === id).length);
    }
    return counts;
  }, [groups, rosters]);

  return (
    <Modal
      accent={LIBRARY_HEADER_ACCENTS.projects}
      isOpen={isOpen}
      onClose={() => void requestClose()}
      title={`Groups — ${projectTitle}`}
      allowFullscreen
      maxWidth="max-w-5xl"
      contentClassName="flex min-h-0 flex-col px-6 pb-5"
    >
      <div className="flex min-h-0 flex-1 flex-col gap-3 py-2">
        {roster ? (
          <ClassGroupsEditor
            key={classId}
            roster={roster}
            classId={classId}
            classGroups={classGroups}
            runId={runId}
            orgId={orgId}
            classPicker={(locked) => (
              <div>
                <SectionLabel
                  size="xs"
                  tracking="wider"
                  tone="secondary"
                  space="xs"
                  htmlFor="project-groups-class"
                >
                  Class
                </SectionLabel>
                <Select
                  id="project-groups-class"
                  anchor={tourAttr('projects.groups-class')}
                  value={rosterId}
                  disabled={locked}
                  onChange={setRosterId}
                  className="w-full sm:max-w-md"
                  options={[
                    ...(rosters.length === 0
                      ? [{ value: '', label: 'No classes yet' }]
                      : []),
                    ...rosters.map((r) => {
                      const count = groupCountByRoster.get(r.id) ?? 0;
                      const base =
                        count > 0
                          ? `${r.name} (${count} group${count === 1 ? '' : 's'})`
                          : r.name;
                      return {
                        value: r.id,
                        label: rosterHasStudentSignIn(r)
                          ? base
                          : `${base}, no student sign-in`,
                      };
                    }),
                  ]}
                />
                {locked && (
                  <p className="mt-1 text-xs text-slate-500">
                    Save or undo your changes before switching class.
                  </p>
                )}
              </div>
            )}
            onSave={(entries, deleteGroupIds) =>
              onSave(classId, entries, deleteGroupIds)
            }
            onClose={onClose}
            onDirtyChange={(dirty) => {
              dirtyRef.current = dirty;
            }}
            onBusyChange={(saving) => {
              busyRef.current = saving;
            }}
          />
        ) : (
          <p className="text-sm text-slate-500">
            Add a class in Classes first, then build its groups here.
          </p>
        )}
      </div>
    </Modal>
  );
};

interface ClassGroupsEditorProps {
  roster: ClassRoster;
  classId: string;
  classGroups: ProjectGroup[];
  runId: string | null;
  orgId: string | null | undefined;
  classPicker: (locked: boolean) => React.ReactNode;
  onSave: (
    entries: ProjectGroupImportEntry[],
    deleteGroupIds: string[]
  ) => Promise<void>;
  onClose: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onBusyChange: (busy: boolean) => void;
}

const GroupColorPicker: React.FC<{
  name: string;
  color: string;
  onPick: (color: string) => void;
}> = ({ name, color, onPick }) => {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useClickOutside(wrapperRef, () => setOpen(false));
  return (
    <div ref={wrapperRef} className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-label={`Change the color of ${name}`}
        {...tourAttr('projects.group-color')}
        aria-haspopup="true"
        aria-expanded={open}
        title="Change color"
        className={`block h-5 w-5 rounded-full border-2 border-white shadow-sm ring-1 ring-slate-300 ${color}`}
      />
      {open && (
        <div
          role="group"
          aria-label={`Colors for ${name}`}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return;
            e.stopPropagation();
            setOpen(false);
            triggerRef.current?.focus();
          }}
          className="absolute left-0 top-7 z-20 grid w-44 grid-cols-6 gap-1.5 rounded-xl border border-slate-200 bg-white p-2 shadow-lg"
        >
          {PROJECT_GROUP_COLORS.map((option) => (
            // no-tour-anchor: one swatch per palette color, generated from the palette
            <button
              key={option}
              type="button"
              aria-label={option.replace(/^bg-/, '').replace(/-\d+$/, '')}
              aria-pressed={option === color}
              onClick={() => {
                onPick(option);
                setOpen(false);
                triggerRef.current?.focus();
              }}
              className={`h-5 w-5 rounded-full ${option} ${
                option === color
                  ? 'ring-2 ring-slate-900 ring-offset-1'
                  : 'hover:scale-110'
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
};

const studentName = (student: Student): string =>
  `${student.firstName} ${student.lastName}`.trim() || 'Unnamed student';

const ClassGroupsEditor: React.FC<ClassGroupsEditorProps> = ({
  roster,
  classId,
  classGroups,
  runId,
  orgId,
  classPicker,
  onSave,
  onClose,
  onDirtyChange,
  onBusyChange,
}) => {
  const [original] = useState<DraftGroup[]>(() => draftFromGroups(classGroups));
  const [draft, setDraft] = useState<DraftGroup[]>(original);
  const [selected, setSelected] = useState<DraftMember | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasSignIn = !classId.startsWith('local:');
  const testClass =
    !roster.classlinkClassId?.trim() && Boolean(roster.testClassId?.trim());
  const hasStoredMembers = original.some((g) => g.members.length > 0);
  const { byStudentUid, targetRefKeyByStudentUid } =
    useAssignmentPseudonymsMulti(
      hasSignIn && hasStoredMembers ? runId : null,
      [classId],
      orgId
    );

  const ctx = useMemo<GroupDraftContext>(() => {
    const studentsById = new Map(roster.students.map((s) => [s.id, s]));
    const byRefKey = new Map<string, string>();
    for (const s of roster.students) {
      if (s.classLinkSourcedId)
        byRefKey.set(`classlink:${s.classLinkSourcedId}`, s.id);
      if (s.email) byRefKey.set(`test:${s.email.toLowerCase()}`, s.id);
    }
    const studentIdByUid = new Map<string, string>();
    for (const [uid, refKey] of targetRefKeyByStudentUid) {
      const studentId = byRefKey.get(refKey);
      if (studentId) studentIdByUid.set(uid, studentId);
    }
    return { studentIdByUid, studentsById, testClass };
  }, [roster.students, targetRefKeyByStudentUid, testClass]);

  const namesPending =
    hasSignIn && hasStoredMembers && targetRefKeyByStudentUid.size === 0;

  const commit = useMemo(
    () => buildGroupCommit(original, draft, classId, ctx),
    [classId, ctx, draft, original]
  );
  const changeCount = commit.entries.length + commit.deleteGroupIds.length;
  const isDirty = changeCount > 0;
  const reportDirty = useEffectEvent(onDirtyChange);
  useLayoutEffect(() => {
    reportDirty(isDirty);
    return () => reportDirty(false);
  }, [isDirty]);

  const unassigned = namesPending
    ? []
    : unassignedStudents(draft, roster.students, ctx);
  const noSignIn = roster.students.filter((s) => !canJoinGroup(s, testClass));
  const oversized = draft.filter((g) => g.members.length > MAX_MEMBERS);

  const labelFor = (member: DraftMember): string => {
    const studentId = resolvedStudentId(member, ctx);
    const student = studentId ? ctx.studentsById.get(studentId) : undefined;
    if (student) return studentName(student);
    const named = member.uid ? byStudentUid.get(member.uid) : undefined;
    if (named) return `${named.givenName} ${named.familyName}`.trim();
    return namesPending ? 'Loading name…' : 'Student not on this roster';
  };

  const selectedKey = selected ? memberKey(selected, ctx) : null;
  const selectedGroupId = selectedKey
    ? (draft.find((g) =>
        g.members.some((m) => memberKey(m, ctx) === selectedKey)
      )?.id ?? null)
    : null;

  const moveTo = (member: DraftMember, groupId: string | null): void => {
    setDraft((current) => moveMember(current, member, groupId, ctx));
    setSelected(null);
  };

  const toggleSelected = (member: DraftMember): void =>
    setSelected((current) =>
      current && memberKey(current, ctx) === memberKey(member, ctx)
        ? null
        : member
    );

  const addGroup = (): void => {
    setDraft((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        name: nextGroupName(current),
        color: defaultGroupColor(current.length),
        members: [],
        isNew: true,
      },
    ]);
  };

  const recolorGroup = (groupId: string, color: string): void =>
    setDraft((current) =>
      current.map((g) => (g.id === groupId ? { ...g, color } : g))
    );

  const renameGroup = (groupId: string, name: string): void =>
    setDraft((current) =>
      current.map((g) => (g.id === groupId ? { ...g, name } : g))
    );

  const deleteGroup = (groupId: string): void => {
    setDraft((current) => current.filter((g) => g.id !== groupId));
    setConfirmDeleteId(null);
    if (selectedGroupId === groupId) setSelected(null);
  };

  const handleSave = async (): Promise<void> => {
    setBusy(true);
    onBusyChange(true);
    setError(null);
    try {
      await onSave(commit.entries, commit.deleteGroupIds);
      onClose();
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : 'The groups could not be saved.'
      );
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  };

  const dragProps = (member: DraftMember) => ({
    draggable: !namesPending,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData(DRAG_TYPE, memberKey(member, ctx));
      e.dataTransfer.effectAllowed = 'move';
      setSelected(member);
    },
  });

  const dropProps = (groupId: string | null) => ({
    onDragOver: (e: React.DragEvent) => {
      if (e.dataTransfer.types.includes(DRAG_TYPE)) e.preventDefault();
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      if (selected) moveTo(selected, groupId);
    },
  });

  const memberChip = (member: DraftMember, groupName: string | null) => {
    const key = memberKey(member, ctx);
    const label = labelFor(member);
    const isSelected = key === selectedKey;
    return (
      <li
        key={key}
        {...dragProps(member)}
        className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-sm ${
          isSelected
            ? 'border-brand-blue-primary bg-brand-blue-primary/10 ring-2 ring-brand-blue-primary/40'
            : 'border-slate-200 bg-white'
        }`}
      >
        <button
          type="button"
          onClick={() => toggleSelected(member)}
          {...tourAttr('projects.member-select')}
          disabled={namesPending}
          aria-pressed={isSelected}
          className="min-w-0 flex-1 truncate text-left font-medium text-slate-800 disabled:cursor-default"
          title={isSelected ? 'Select where to move' : 'Move'}
        >
          {label}
          {isSelected && (
            <span className="ml-1 text-xs font-bold text-brand-blue-primary">
              · moving
            </span>
          )}
        </button>
        {groupName && (
          <button
            type="button"
            onClick={() => moveTo(member, null)}
            {...tourAttr('projects.member-remove')}
            disabled={namesPending}
            aria-label={`Take ${label} out of ${groupName}`}
            title="Take out of group"
            className="shrink-0 rounded-sm p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
          >
            <X className="h-3.5 w-3.5" aria-hidden />
          </button>
        )}
      </li>
    );
  };

  return (
    <>
      {classPicker(isDirty)}
      {!rosterHasStudentSignIn(roster) && (
        <p
          role="note"
          className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800"
        >
          {NO_STUDENT_SIGN_IN_WARNING}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          onClick={addGroup}
          {...tourAttr('projects.add-group')}
          disabled={draft.length >= MAX_GROUPS}
          variant="outline"
          textCase="sentence"
        >
          <Plus className="h-4 w-4" aria-hidden />
          Add group
        </Button>
        {unassigned.length > 0 && draft.length > 0 && (
          <Button
            type="button"
            onClick={() =>
              setDraft((current) => spreadUnassigned(current, unassigned))
            }
            {...tourAttr('projects.spread-students')}
            variant="outline"
            textCase="sentence"
          >
            <Shuffle className="h-4 w-4" aria-hidden />
            Spread {unassigned.length} ungrouped student
            {unassigned.length === 1 ? '' : 's'} across groups
          </Button>
        )}
        <p className="text-xs text-slate-500 sm:ml-auto">
          Tap or drag students into groups.
        </p>
      </div>

      {namesPending && (
        <p role="status" className="text-xs text-slate-500">
          Loading names…
        </p>
      )}

      <div className="grid min-h-0 flex-1 gap-3 overflow-y-auto pr-1 pb-3 md:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="grid content-start gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {draft.length === 0 && (
            <div className="col-span-full rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
              No groups in this class yet. Select Add group to make one.
            </div>
          )}
          {draft.map((group, index) => {
            const name = group.name.trim() || `Group ${index + 1}`;
            const canReceive =
              selected !== null && selectedGroupId !== group.id;
            return (
              <section
                key={group.id}
                aria-label={name}
                {...dropProps(group.id)}
                className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3"
              >
                <div className="flex items-center gap-1.5">
                  <GroupColorPicker
                    name={name}
                    color={resolveGroupColor(group.color, index)}
                    onPick={(color) => recolorGroup(group.id, color)}
                  />
                  <TextField
                    value={group.name}
                    onChange={(v) => renameGroup(group.id, v)}
                    aria-label={`Name of ${name}`}
                    anchor={tourAttr('projects.group-name')}
                    maxLength={60}
                    className="min-w-0 flex-1 font-bold"
                  />
                  <span className="shrink-0 text-xs text-slate-500">
                    {group.members.length} student
                    {group.members.length === 1 ? '' : 's'}
                  </span>
                  <IconButton
                    icon={<Trash2 className="h-4 w-4" aria-hidden />}
                    label={`Delete ${name}`}
                    variant="danger-hover"
                    size="xs"
                    shape="tight"
                    className="shrink-0"
                    onClick={() =>
                      group.isNew
                        ? deleteGroup(group.id)
                        : setConfirmDeleteId(group.id)
                    }
                    {...tourAttr('projects.group-delete')}
                    title="Delete group"
                  />
                </div>

                {confirmDeleteId === group.id && (
                  <div
                    role="alert"
                    className="rounded-lg border border-red-200 bg-white p-2 text-xs text-slate-700"
                  >
                    <p>
                      Delete {name}? Its progress, links and grade are removed
                      when you save, and its students go back to Not in a group.
                      Files already saved to your Drive stay there.
                    </p>
                    <div className="mt-2 flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        {...tourAttr('projects.group-keep')}
                        className="rounded-md px-2 py-1 font-semibold text-slate-600 hover:bg-slate-100"
                      >
                        Keep
                      </button>
                      <Button
                        type="button"
                        onClick={() => deleteGroup(group.id)}
                        {...tourAttr('projects.group-delete-confirm')}
                        variant="danger-solid"
                        textCase="sentence"
                        size="xs"
                      >
                        Delete group
                      </Button>
                    </div>
                  </div>
                )}

                <ul className="flex flex-col gap-1">
                  {group.members.map((m) => memberChip(m, name))}
                </ul>
                {group.members.length === 0 && !canReceive && (
                  <p className="text-xs text-slate-500">No students yet.</p>
                )}
                {group.members.length > MAX_MEMBERS && (
                  <p className="text-xs font-semibold text-brand-red-primary">
                    A group holds at most {MAX_MEMBERS} students.
                  </p>
                )}
                {canReceive && (
                  <button
                    type="button"
                    onClick={() => selected && moveTo(selected, group.id)}
                    {...tourAttr('projects.group-move-here')}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-brand-blue-primary/50 px-2 py-1.5 text-sm font-semibold text-brand-blue-primary hover:bg-brand-blue-primary/5"
                  >
                    <ArrowRightLeft className="h-4 w-4" aria-hidden />
                    Move here
                  </button>
                )}
              </section>
            );
          })}
        </div>

        {hasSignIn && (
          <section
            aria-label="Not in a group"
            {...dropProps(null)}
            className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3"
          >
            <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
              <Users className="h-4 w-4" aria-hidden />
              Not in a group
              <span className="text-xs font-normal text-slate-500">
                {unassigned.length}
              </span>
            </h3>
            {selected && selectedGroupId && (
              <button
                type="button"
                onClick={() => moveTo(selected, null)}
                {...tourAttr('projects.take-out')}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-slate-300 px-2 py-1.5 text-sm font-semibold text-slate-600 hover:bg-slate-50"
              >
                <UserMinus className="h-4 w-4" aria-hidden />
                Take out of group
              </button>
            )}
            <ul className="flex flex-col gap-1">
              {unassigned.map((s) => memberChip({ studentId: s.id }, null))}
            </ul>
            {!namesPending && unassigned.length === 0 && (
              <p className="text-xs text-slate-500">Everyone is in a group.</p>
            )}
            {noSignIn.length > 0 && (
              <p className="text-xs text-slate-500">
                {noSignIn.map(studentName).join(', ')}{' '}
                {noSignIn.length === 1 ? 'has' : 'have'} no district sign-in on
                this roster, so they can&apos;t join a group.
              </p>
            )}
          </section>
        )}
      </div>

      {error && (
        <p
          role="status"
          className="flex items-start gap-1.5 text-xs font-semibold text-brand-red-primary"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {error}
        </p>
      )}

      <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-3">
        <span className="mr-auto text-xs text-slate-500" role="status">
          {isDirty
            ? `${changeCount} group${changeCount === 1 ? '' : 's'} changed, not saved yet`
            : 'No changes'}
        </span>
        {isDirty && (
          <Button
            type="button"
            onClick={() => {
              setDraft(original);
              setSelected(null);
              setConfirmDeleteId(null);
            }}
            disabled={busy}
            {...tourAttr('projects.groups-undo')}
            variant="quiet"
            textCase="sentence"
            shape="xl"
          >
            Undo changes
          </Button>
        )}
        <Button
          type="button"
          onClick={onClose}
          {...tourAttr('projects.groups-close')}
          disabled={busy}
          variant="quiet"
          textCase="sentence"
          shape="xl"
        >
          {isDirty ? 'Cancel' : 'Close'}
        </Button>
        <Button
          type="button"
          onClick={() => void handleSave()}
          {...tourAttr('projects.groups-save')}
          disabled={busy || !isDirty || oversized.length > 0}
          textCase="sentence"
          shape="xl"
        >
          {busy ? 'Saving…' : 'Save changes'}
        </Button>
      </div>
    </>
  );
};
