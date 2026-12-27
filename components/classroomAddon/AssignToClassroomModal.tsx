import { Button } from '@/components/common/Button';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, GraduationCap, Loader2 } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { functions, db } from '@/config/firebase';
import { useAuth } from '@/context/useAuth';
import type { ClassroomAttachmentLink } from '@/types';
import { logError } from '@/utils/logError';
import {
  requestClassroomAssignToken,
  CLASSROOM_COURSES_READONLY_SCOPE,
  ensureGis,
  requestAccessToken,
} from '@/components/classroomAddon/gisOAuth';
import {
  listTeacherCourses,
  type GoogleClassroomCourse,
} from '@/utils/classroomCourses';
import {
  assignToClassroom,
  buildClassroomAttachmentLink,
  persistClassroomAttachmentLinks,
  type AssignRunnerKind,
  type AssignToClassroomResult,
} from '@/utils/assignToClassroom';
import {
  DEFAULT_DUE_TIME,
  dueInputsToEpoch,
  splitDueAtToInputs,
} from '@/utils/localDate';
import { findLinkedClassroomCourseId } from '@/utils/classroomCourseLinks';
import { useViewAsOutward } from '@/hooks/useViewAsOutward';
import { SectionLabel } from '@/components/common/SectionLabel';
import { Spinner } from '@/components/common/Spinner';

interface AssignToClassroomModalProps {
  isOpen: boolean;
  onClose: () => void;
  kind: AssignRunnerKind;
  sessionId: string;
  quizCode?: string;
  title: string;
  maxPoints?: number;
  initialDueAt?: number | null;
  initialDueAtHasTime?: boolean;
  classlinkClassIds?: string[];
  addToast: (message: string, type: 'success' | 'error' | 'info') => void;
  onAssigned?: (result: AssignToClassroomResult) => void;
}

type Phase = 'loading' | 'pick' | 'error' | 'assigning';

export const AssignToClassroomModal: React.FC<AssignToClassroomModalProps> = ({
  isOpen,
  onClose,
  kind,
  sessionId,
  quizCode,
  title,
  maxPoints,
  initialDueAt,
  initialDueAtHasTime,
  classlinkClassIds,
  addToast,
  onAssigned,
}) => {
  const { user } = useAuth();
  const [phase, setPhase] = useState<Phase>('loading');
  const [courses, setCourses] = useState<GoogleClassroomCourse[]>([]);
  const [selectedCourseIds, setSelectedCourseIds] = useState<string[]>([]);
  const [autoLinked, setAutoLinked] = useState(false);
  const initialDue = splitDueAtToInputs(
    initialDueAt ?? null,
    initialDueAtHasTime
  );
  const [dueDate, setDueDate] = useState(initialDue.date);
  const [dueTime, setDueTime] = useState(initialDue.time);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const accessTokenRef = useRef<string | null>(null);
  const userEmail = user?.email ?? undefined;

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    void (async () => {
      try {
        const token = await requestClassroomAssignToken(userEmail);
        if (cancelled) return;
        accessTokenRef.current = token;
        const list = await listTeacherCourses(token);
        if (cancelled) return;
        setCourses(list);
        if (classlinkClassIds && classlinkClassIds.length > 0 && user?.uid) {
          try {
            const linkedId = await findLinkedClassroomCourseId(
              db,
              classlinkClassIds,
              user.uid
            );
            if (cancelled) return;
            if (linkedId && list.some((c) => c.id === linkedId)) {
              setSelectedCourseIds([linkedId]);
              setAutoLinked(true);
            }
          } catch {
            // Ignore — fall back to the manual picker.
          }
        }
        setErrorMsg(null);
        setPhase('pick');
      } catch (err) {
        if (cancelled) return;
        setErrorMsg(
          err instanceof Error ? err.message : 'Failed to load your courses.'
        );
        setPhase('error');
      }
    })();
    return () => {
      cancelled = true;
    };
    // This effect mints the OAuth token + lists courses ONCE per open; it reads
    // `classlinkClassIds`/`user.uid` at run time only (for the reverse lookup) —
    // adding them as deps would re-run and re-fire the consent popup, so they're
    // intentionally excluded (the modal mounts fresh per open, so values are
    // current).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, userEmail, reloadNonce]);

  const outward = useViewAsOutward();

  const handleAssign = useCallback(async () => {
    if (selectedCourseIds.length === 0) return;
    if (outward.active) return;
    const uid = user?.uid;
    if (!uid) {
      addToast('You must be signed in to assign.', 'error');
      return;
    }
    setPhase('assigning');
    setErrorMsg(null);
    try {
      let token = accessTokenRef.current;
      if (!token) {
        await ensureGis();
        token = await requestAccessToken(
          CLASSROOM_COURSES_READONLY_SCOPE,
          user?.email ?? undefined
        );
        accessTokenRef.current = token;
      }

      const dueAt = dueInputsToEpoch(dueDate, dueTime);
      const dueHasTime = dueAt != null;

      const links: ClassroomAttachmentLink[] = [];
      const failedCourses: string[] = [];
      let firstResult: AssignToClassroomResult | null = null;
      for (const courseId of selectedCourseIds) {
        try {
          const result = await assignToClassroom(functions, {
            accessToken: token,
            courseId,
            origin: window.location.origin,
            kind,
            quizCode: kind === 'quiz' ? quizCode : undefined,
            sessionId,
            title,
            maxPoints,
            dueAt,
            dueHasTime,
          });
          firstResult ??= result;
          const link = buildClassroomAttachmentLink(result, courseId);
          if (link) links.push(link);
        } catch (err) {
          logError('AssignToClassroomModal.assign', err, {
            courseId,
            sessionId,
          });
          failedCourses.push(
            courses.find((c) => c.id === courseId)?.name ?? courseId
          );
        }
      }

      if (links.length > 0) {
        try {
          await persistClassroomAttachmentLinks(
            db,
            kind,
            sessionId,
            uid,
            links
          );
        } catch {
          addToast(
            'Assigned to Classroom, but could not link grade sync. Re-open Results to retry.',
            'info'
          );
        }
      }

      if (firstResult === null) {
        setErrorMsg('Failed to assign to Google Classroom.');
        setPhase('pick');
        return;
      }

      const assignedCount = selectedCourseIds.length - failedCourses.length;
      if (failedCourses.length > 0) {
        addToast(
          `Assigned to ${assignedCount} course${assignedCount === 1 ? '' : 's'}; ` +
            `${failedCourses.length} failed (${failedCourses.join(', ')}).`,
          'info'
        );
      } else {
        addToast(
          links.length > 0
            ? `Assigned to Google Classroom${assignedCount > 1 ? ` (${assignedCount} courses)` : ''} — students launch it in Classroom.`
            : 'Assigned to Google Classroom as a link (this account can’t embed the activity).',
          'success'
        );
      }
      onAssigned?.(firstResult);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to assign to Google Classroom.'
      );
      setPhase('pick');
    }
  }, [
    selectedCourseIds,
    user,
    kind,
    quizCode,
    sessionId,
    title,
    maxPoints,
    dueDate,
    dueTime,
    courses,
    addToast,
    onAssigned,
    onClose,
    outward.active,
  ]);

  const customHeader = (
    <div className="flex items-center gap-3 px-6 py-3.5 shrink-0 bg-brand-blue-primary text-white rounded-t-2xl">
      <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white/15 text-white">
        <GraduationCap size={20} />
      </span>
      <div className="min-w-0">
        <SectionLabel as="p" tone="onDarkStrong" space="none">
          Assign to Google Classroom
        </SectionLabel>
        <h3 className="font-black text-base text-white truncate">{title}</h3>
      </div>
    </div>
  );

  const busy = phase === 'loading' || phase === 'assigning';
  const footer = (
    <div className="flex items-center justify-end gap-2">
      <button
        type="button"
        onClick={onClose}
        disabled={phase === 'assigning'}
        className="text-sm font-bold text-slate-500 hover:text-slate-700 px-4 py-2 rounded-lg transition-colors disabled:opacity-50"
      >
        Cancel
      </button>
      <Button
        type="button"
        onClick={() => void handleAssign()}
        disabled={selectedCourseIds.length === 0 || busy || outward.active}
        title={outward.active ? 'Not available in View as' : undefined}
        textCase="sentence"
      >
        {phase === 'assigning' && <Spinner size="sm" />}
        {phase === 'assigning'
          ? 'Assigning…'
          : selectedCourseIds.length > 1
            ? `Assign to ${selectedCourseIds.length} courses`
            : 'Assign'}
      </Button>
    </div>
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      customHeader={customHeader}
      footer={footer}
      maxWidth="max-w-lg"
      ariaLabel="Assign to Google Classroom"
    >
      <div className="py-4 space-y-4">
        {phase === 'loading' && (
          <div className="flex items-center justify-center gap-2 py-10 text-slate-500">
            <Loader2 size={18} className="animate-spin" />
            <span className="text-sm font-semibold">
              Loading your Google Classroom courses…
            </span>
          </div>
        )}

        {phase === 'error' && (
          <div className="py-6 text-center space-y-3">
            <AlertTriangle size={28} className="mx-auto text-amber-500" />
            <p className="text-sm text-slate-600">{errorMsg}</p>
            <button
              type="button"
              onClick={() => {
                setPhase('loading');
                setErrorMsg(null);
                setReloadNonce((n) => n + 1);
              }}
              className="text-sm font-bold text-brand-blue-primary hover:underline"
            >
              Try again
            </button>
          </div>
        )}

        {(phase === 'pick' || phase === 'assigning') && (
          <>
            {errorMsg && (
              <div className="flex items-start gap-2 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {autoLinked && (
              <div className="flex items-start gap-2 rounded-lg bg-brand-blue-lighter/30 border border-brand-blue-primary/20 px-3 py-2 text-sm text-brand-blue-dark">
                <GraduationCap size={16} className="mt-0.5 shrink-0" />
                <span>Course picked from your class link.</span>
              </div>
            )}

            <div>
              {/* Not a <label>: the course list is a checkbox group, not a
                  single labeled form control. Use a heading + an id'd hint wired
                  as the group's aria-describedby so the "pick one or more"
                  affordance is announced. */}
              <SectionLabel
                as="div"
                size="xs"
                tracking="wide"
                block={false}
                className="flex items-center justify-between mb-2"
              >
                <span>Courses</span>
                <span
                  id="assign-classroom-course-hint"
                  className="font-normal normal-case text-slate-500"
                >
                  Pick one or more
                </span>
              </SectionLabel>
              {courses.length === 0 ? (
                <p className="text-sm text-slate-500 py-4 text-center">
                  No active Google Classroom courses found.
                </p>
              ) : (
                <div
                  role="group"
                  aria-label="Google Classroom courses"
                  aria-describedby="assign-classroom-course-hint"
                  className="max-h-64 overflow-y-auto custom-scrollbar rounded-lg border border-slate-200 divide-y divide-slate-100"
                >
                  {courses.map((c) => {
                    const checked = selectedCourseIds.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        onClick={() => {
                          setSelectedCourseIds((prev) =>
                            prev.includes(c.id)
                              ? prev.filter((id) => id !== c.id)
                              : [...prev, c.id]
                          );
                          setAutoLinked(false);
                        }}
                        disabled={phase === 'assigning'}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 text-left transition-colors disabled:cursor-not-allowed ${
                          checked
                            ? 'bg-brand-blue-primary/5'
                            : 'hover:bg-slate-50'
                        }`}
                      >
                        <span
                          className={`inline-flex items-center justify-center w-4 h-4 rounded border-2 shrink-0 ${
                            checked
                              ? 'border-brand-blue-primary bg-brand-blue-primary text-white'
                              : 'border-slate-300'
                          }`}
                        >
                          {checked && <Check size={12} strokeWidth={3} />}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-slate-800 truncate">
                            {c.name}
                          </span>
                          {c.section && (
                            <span className="block text-xs text-slate-500 truncate">
                              {c.section}
                            </span>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div>
              <SectionLabel
                size="xs"
                tracking="wide"
                space="md"
                htmlFor="assign-classroom-due-date"
              >
                Due date{' '}
                <span className="font-normal normal-case">(optional)</span>
              </SectionLabel>
              <div className="flex gap-2">
                <input
                  id="assign-classroom-due-date"
                  type="date"
                  value={dueDate}
                  disabled={phase === 'assigning'}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-800 text-sm focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40"
                />
                <input
                  type="time"
                  aria-label="Due time"
                  value={dueTime}
                  disabled={phase === 'assigning' || !dueDate}
                  onChange={(e) =>
                    setDueTime(e.target.value || DEFAULT_DUE_TIME)
                  }
                  className="w-32 px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-800 text-sm focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40 disabled:opacity-50 disabled:cursor-not-allowed"
                />
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Matches the Classroom due date.
              </p>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};
