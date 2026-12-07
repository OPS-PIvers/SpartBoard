// The Activity Wall Assign flow, shared by the widget's library and the Library page.
import React, { useState } from 'react';
import type { ActivityWallAssignment, ActivityWallLibraryEntry } from '@/types';
import { useDashboard } from '@/context/useDashboard';
import {
  addClassesToSharedWall,
  planWallAssign,
  saveWallAssign,
  wallAssignmentsOf,
} from '@/utils/activityWallAssign';
import { logError } from '@/utils/logError';
import { writeSessionMirror } from './hooks/useActivityWallSession';
import {
  ActivityWallAssignStepper,
  type WallAssignChoices,
} from './ActivityWallAssignStepper';

export function useActivityWallAssignFlow({
  uid,
  assignments,
  saveActivity,
}: {
  uid: string | undefined;
  assignments: readonly ActivityWallAssignment[];
  saveActivity: ((entry: ActivityWallLibraryEntry) => Promise<void>) | null;
}): {
  openAssign: ((entry: ActivityWallLibraryEntry) => void) | null;
  dialog: React.ReactNode;
} {
  const { rosters, addToast } = useDashboard();
  const [assigning, setAssigning] = useState<ActivityWallLibraryEntry | null>(
    null
  );
  if (!uid || !saveActivity) return { openAssign: null, dialog: null };
  const writeMirror = (entry: ActivityWallLibraryEntry) =>
    writeSessionMirror(uid, entry);

  const submit = async (
    base: ActivityWallLibraryEntry,
    choices: WallAssignChoices
  ) => {
    const entry: ActivityWallLibraryEntry = {
      ...base,
      ...choices.rules,
      updatedAt: Date.now(),
    };
    const picked = rosters.filter((r) => choices.rosterIds.includes(r.id));
    const plan = planWallAssign({
      uid,
      entry,
      mode: choices.mode,
      picked,
      existing: assignments,
      now: Date.now(),
    });
    try {
      // A wall for each class still keeps the rules on the wall itself.
      if (!plan.entry) {
        await saveActivity(entry);
        await writeMirror(entry);
      }
      await saveWallAssign(uid, entry, plan, saveActivity, writeMirror);
      addToast(`${entry.title || 'Untitled wall'} is assigned.`, 'success');
      setAssigning(null);
    } catch (err) {
      logError('ActivityWall.assign', err);
      addToast("Couldn't assign this wall. Try again.", 'error');
    }
  };

  const addToOpen = async (
    base: ActivityWallLibraryEntry,
    assignmentId: string,
    rosterIds: string[]
  ) => {
    const target = assignments.find((a) => a.id === assignmentId);
    if (!target) return;
    try {
      await addClassesToSharedWall(
        uid,
        base,
        target,
        rosters.filter((r) => rosterIds.includes(r.id)),
        saveActivity,
        writeMirror
      );
      addToast('Classes added to the assignment.', 'success');
      setAssigning(null);
    } catch (err) {
      logError('ActivityWall.addToAssignment', err);
      addToast("Couldn't add these classes. Try again.", 'error');
    }
  };

  return {
    openAssign: setAssigning,
    dialog: assigning ? (
      <ActivityWallAssignStepper
        key={assigning.id}
        entry={assigning}
        rosters={rosters}
        assignments={wallAssignmentsOf(assignments, assigning.id)}
        onSubmit={(choices) => submit(assigning, choices)}
        onAddToOpen={(id, rosterIds) => addToOpen(assigning, id, rosterIds)}
        onClose={() => setAssigning(null)}
      />
    ) : null,
  };
}
