import React, { useEffect, useState } from 'react';
import {
  AssignedMergeDialog,
  type AssignedMergeState,
  type MergeRow,
} from '@/components/common/library/assigned';
import { LIBRARY_HEADER_ACCENTS } from '@/components/common/library/libraryAccents';
import { useAuth } from '@/context/useAuth';
import { useDashboard } from '@/context/useDashboard';
import { useDialog } from '@/context/useDialog';
import { fetchAssignmentStudentNames } from '@/hooks/useAssignmentPseudonyms';
import type { QuizAssignment } from '@/types';
import { logError } from '@/utils/logError';
import {
  applyQuizMerge,
  previewQuizMerge,
  type MergeBlock,
  type MergeCell,
  type MergePreview,
  MAX_MERGE_ASSIGNMENTS,
} from '@/utils/mergeQuizAssignments';
import {
  compareNameText,
  lastFirst,
  UNNAMED_STUDENT,
} from '@/utils/studentName';

const when = (ms: number) =>
  new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
const day = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });

/** The teacher's words for why these assignments can't merge. */
function mergeBlockMessage(block: MergeBlock, label: string): string {
  const it = label ? `The ${label} assignment` : 'One of these assignments';
  switch (block) {
    case 'different-quiz':
      return 'These assignments are for different quizzes. Only assignments of the same quiz can be merged.';
    case 'changed-questions':
      return 'The questions or answers changed between these assignments. Only assignments with the same questions can be merged.';
    case 'different-settings':
      return 'These assignments use different quiz settings. Only assignments with the same settings can be merged.';
    case 'still-open':
      return `${it} is still open. Close it before merging.`;
    case 'student-working':
      return `A student is still working on ${it.charAt(0).toLowerCase()}${it.slice(1)}. Merge once every student has submitted.`;
    case 'paper':
      return 'Assignments on paper cannot be merged.';
    case 'view-only':
      return 'View-only assignments cannot be merged.';
    case 'review':
      return 'Review games cannot be merged.';
    case 'classroom':
      return `${it} is attached to Google Classroom. Assignments in Google Classroom cannot be merged.`;
    case 'schoology-link':
      return `${it} was opened from a Schoology link. Assignments opened from Schoology cannot be merged.`;
    case 'plc':
      return 'These assignments are shared with different PLCs. Only assignments shared with the same PLC can be merged.';
    case 'plc-norming':
      return `${it} has answers shared with your PLC for scoring practice. It cannot be merged.`;
    case 'too-many':
      return 'These assignments have too many students to merge at once. Merge fewer assignments at a time.';
    case 'student-pass':
      return `A student still has extra time on ${it.charAt(0).toLowerCase()}${it.slice(1)}. Merge once their time ends.`;
    case 'schoology-many':
      return 'More than one of these assignments was pushed to Schoology. Merge only one pushed assignment at a time.';
    case 'not-found':
      return 'One of these assignments could not be found. Try again.';
  }
}

const cellView = (c: MergeCell) => ({
  main: c.pct === null ? 'Not graded' : `${c.pct}%`,
  sub: c.submittedAt ? `Submitted ${day(c.submittedAt)}` : 'Not submitted',
});

type Ready = Extract<MergePreview, { ok: true }>;

interface Loaded {
  preview: Ready;
  names: Map<string, string>;
}

/** Merge dialog for picked Quiz assignments; `onDone(true)` once merged. */
export const QuizMergeDialog: React.FC<{
  assignments: QuizAssignment[];
  onDone: (merged: boolean) => void;
}> = ({ assignments, onDone }) => {
  const { orgId, user } = useAuth();
  const teacherUid = user?.uid ?? '';
  const { addToast } = useDashboard();
  const { showConfirm } = useDialog();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [checks, setChecks] = useState(0);
  const ids = assignments.map((a) => a.id);
  const idsKey = ids.join('|');
  const title = assignments[0]?.quizTitle ?? '';
  const createdAt = new Map(assignments.map((a) => [a.id, a.createdAt]));

  useEffect(() => {
    let live = true;
    const run = async () => {
      if (idsKey.split('|').length > MAX_MERGE_ASSIGNMENTS) {
        setBlocked(
          `Select up to ${MAX_MERGE_ASSIGNMENTS} assignments to merge at once.`
        );
        return;
      }
      const p = await previewQuizMerge(idsKey.split('|'));
      if (!p.ok) {
        const at = p.assignmentId ? createdAt.get(p.assignmentId) : undefined;
        if (live) setBlocked(mergeBlockMessage(p.block, at ? when(at) : ''));
        return;
      }
      const involved = new Set(
        p.conflicts.flatMap((c) => Object.keys(c.results))
      );
      const maps = await Promise.all(
        p.assignments
          .filter((a) => involved.has(a.id))
          .map((a) =>
            fetchAssignmentStudentNames(a.id, a.classIds, orgId, teacherUid)
          )
      );
      const names = new Map<string, string>();
      for (const m of maps) {
        for (const [uid, n] of m) {
          const full = lastFirst(n);
          if (full && !names.has(uid)) names.set(uid, full);
        }
      }
      if (!live) return;
      setLoaded({ preview: p, names });
      setPicks(
        Object.fromEntries(p.conflicts.map((c) => [c.responseKey, c.suggested]))
      );
    };
    run().catch((err: unknown) => {
      logError('QuizMergeDialog.preview', err);
      if (live) setBlocked('Could not check these assignments. Try again.');
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reruns only for a new selection
  }, [idsKey, orgId, teacherUid, checks]);

  const state: AssignedMergeState = blocked
    ? { kind: 'blocked', message: blocked }
    : !loaded
      ? { kind: 'loading' }
      : readyState(loaded, picks);

  const merge = async () => {
    if (!loaded) return;
    const ok = await showConfirm('Merging cannot be undone. Continue?', {
      title: 'Merge assignments',
      variant: 'warning',
      confirmLabel: 'Merge',
    });
    if (!ok) return;
    setBusy(true);
    try {
      const out = await applyQuizMerge(ids, loaded.preview.targetId, picks);
      addToast(`${out.merged + 1} assignments merged.`, 'success');
      onDone(true);
    } catch (err) {
      logError('QuizMergeDialog.merge', err);
      addToast('Could not merge the assignments. Try again.', 'error');
      // A stopped merge may have moved some results, so check again.
      setLoaded(null);
      setChecks((n) => n + 1);
      setBusy(false);
    }
  };

  return (
    <AssignedMergeDialog
      title={title}
      state={state}
      accent={LIBRARY_HEADER_ACCENTS.quiz}
      busy={busy}
      onPick={(key, id) => setPicks((p) => ({ ...p, [key]: id }))}
      onMerge={() => void merge()}
      onClose={() => onDone(false)}
    />
  );
};

function readyState(
  { preview, names }: Loaded,
  picks: Record<string, string>
): AssignedMergeState {
  const byId = new Map(preview.assignments.map((a) => [a.id, a]));
  const target = byId.get(preview.targetId);
  const involved = new Set(
    preview.conflicts.flatMap((c) => Object.keys(c.results))
  );
  const columns = [...preview.assignments]
    .filter((a) => involved.has(a.id))
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((a) => ({
      id: a.id,
      label: when(a.createdAt),
      sub: `${a.students} ${a.students === 1 ? 'student' : 'students'}`,
    }));
  const rows: MergeRow[] = preview.conflicts
    .map((c) => ({
      key: c.responseKey,
      name: names.get(c.studentUid) ?? UNNAMED_STUDENT,
      cells: Object.fromEntries(
        columns.map((col) => {
          const cell = c.results[col.id];
          return [col.id, cell ? cellView(cell) : null];
        })
      ),
      picked: picks[c.responseKey] ?? c.suggested,
    }))
    .sort((a, b) => compareNameText(a.name, b.name));
  return {
    kind: 'ready',
    count: preview.assignments.length,
    targetLabel: target ? when(target.createdAt) : '',
    columns,
    rows,
    schoology: preview.assignments.some((a) => a.schoology),
  };
}
