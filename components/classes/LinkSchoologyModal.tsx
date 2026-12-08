/**
 * LinkSchoologyModal — the "Link to Schoology" review screen (Item D part 2).
 *
 * Lists the Schoology sections SpartBoard has SEEN via a launch but the teacher
 * hasn't linked yet, each pre-matched (best-effort, by roster-email overlap) to
 * one of the teacher's ClassLink classes so the common case is a one-click
 * confirm. Schoology has no "list my courses" API, so the inventory comes from
 * the passive seen-sections feed (a section appears only after a student has
 * launched the teacher's assignment in it).
 *
 * Linking pairs a section's `context_id` to a ClassLink class server-side
 * (`linkLtiCourseV1`, trust-anchored on the carried sessionId) and mirrors the
 * `ltiContextId` onto the roster for link-state display. Shared by SidebarClasses
 * and the dashboard nudge.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { GraduationCap, Loader2, Check, AlertTriangle } from 'lucide-react';
import { Modal } from '@/components/common/Modal';
import { functions } from '@/config/firebase';
import type { ClassRoster } from '@/types';
import {
  linkLtiCourse,
  replacedNote,
  suggestLtiClassLinkMatch,
} from '@/utils/ltiCourseLinks';
import type { SchoologySeenSection } from '@/hooks/useSchoologySeenSections';
import { useSchoologyCourseLinks } from '@/hooks/useSchoologyCourseLinks';
import { useAuth } from '@/context/useAuth';
import { tourAttr, tourFieldAttr } from '@/config/tourAnchors';
import { SchoologyPasteLink } from './SchoologyPasteLink';
import { SchoologyLinkedCourses } from './SchoologyLinkedCourses';
import { SchoologyFindCourses } from './SchoologyFindCourses';
import { syncRosterMirrors } from '@/utils/ltiRosterMirrors';
import { SectionLabel } from '@/components/common/SectionLabel';

interface LinkSchoologyModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** All of the teacher's rosters (ClassLink ones are the link candidates). */
  rosters: ClassRoster[];
  /** The seen-Schoology-section inventory (from useSchoologySeenSections). */
  seenSections: SchoologySeenSection[];
  addToast: (message: string, type: 'success' | 'error' | 'info') => void;
  updateRoster: (id: string, updates: Partial<ClassRoster>) => Promise<void>;
  /** Show "Paste a Schoology course link" (the teacher has a ClassLink or test class). */
  pasteLinkEnabled?: boolean;
  /** Show Find my Schoology courses (the sidebar does; the dashboard nudge doesn't). */
  findCoursesEnabled?: boolean;
}

type RowState = 'idle' | 'linking' | 'linked' | 'error';

export const LinkSchoologyModal: React.FC<LinkSchoologyModalProps> = ({
  isOpen,
  onClose,
  rosters,
  seenSections,
  addToast,
  updateRoster,
  pasteLinkEnabled = false,
  findCoursesEnabled = false,
}) => {
  const { user } = useAuth();
  const courseLinks = useSchoologyCourseLinks(
    user?.uid,
    isOpen && pasteLinkEnabled
  );
  // ClassLink rosters and admin test classes (mock ClassLink) can be paired.
  const candidateRosters = useMemo(
    () => rosters.filter((r) => !!r.classlinkClassId || !!r.testClassId),
    [rosters]
  );
  // Auto-match overlaps OneRoster emails, so only real ClassLink classes take part.
  const matchCandidates = useMemo(
    () => candidateRosters.filter((r) => !!r.classlinkClassId),
    [candidateRosters]
  );

  // A section is already linked when some roster mirrors its contextId. Track
  // ones linked in THIS session too, so a just-linked row leaves the list
  // immediately (before the roster snapshot round-trips).
  const [linkedHere, setLinkedHere] = useState<Set<string>>(new Set());
  // The Find list unmounts with the dialog, so its shown flag resets on open and close.
  const [findListShown, setFindListShown] = useState(false);
  const [openedFor, setOpenedFor] = useState(isOpen);
  if (openedFor !== isOpen) {
    setOpenedFor(isOpen);
    setFindListShown(false);
  }
  const unlinkedSections = useMemo(
    () =>
      seenSections.filter(
        (s) =>
          !linkedHere.has(s.contextId) &&
          !rosters.some((r) => r.ltiContextId === s.contextId)
      ),
    [seenSections, rosters, linkedHere]
  );

  // Per-section chosen rosterId + row status + the auto-match hint.
  const [selections, setSelections] = useState<Record<string, string>>({});
  const [rowState, setRowState] = useState<Record<string, RowState>>({});
  const [hints, setHints] = useState<
    Record<string, { ambiguous: boolean } | undefined>
  >({});

  // Ask the server to auto-match each unlinked section ONCE per open (an
  // external call, so it belongs in an effect). Best-effort: a failure just
  // leaves the manual picker. Keyed by a per-open nonce so re-opening re-runs.
  const suggestedRef = useRef(false);
  useEffect(() => {
    if (!isOpen) {
      suggestedRef.current = false;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- state synced from an external system or reset on open
      setLinkedHere(new Set());
      setSelections({});
      setRowState({});
      setHints({});
      return;
    }
    if (suggestedRef.current) return;
    // Don't burn the once-per-open guard until the data is actually present:
    // if the modal opens before seenSections/rosters load, set the ref only when
    // we truly run the suggest, and let the length deps re-trigger this effect
    // when the inventory arrives (otherwise auto-match would silently never run).
    if (unlinkedSections.length === 0 || matchCandidates.length === 0) return;
    suggestedRef.current = true;
    const candidates = matchCandidates.map((r) => ({
      classlinkClassId: r.classlinkClassId as string,
    }));
    void (async () => {
      for (const section of unlinkedSections) {
        try {
          const res = await suggestLtiClassLinkMatch(functions, {
            contextId: section.contextId,
            sessionId: section.sessionId,
            kind: section.kind,
            candidates,
          });
          if (!res.suggestion) continue;
          const roster = matchCandidates.find(
            (r) => r.classlinkClassId === res.suggestion?.classlinkClassId
          );
          if (!roster) continue;
          setSelections((prev) =>
            // Don't clobber a choice the teacher already made mid-suggest.
            prev[section.contextId]
              ? prev
              : { ...prev, [section.contextId]: roster.id }
          );
          setHints((prev) => ({
            ...prev,
            [section.contextId]: { ambiguous: !!res.ambiguous },
          }));
        } catch {
          // Ignore — the section stays on the manual picker.
        }
      }
    })();
    // The arrays themselves are read at run time (once, guarded by suggestedRef);
    // we depend on their LENGTHS so the effect re-fires when the inventory loads
    // (0 → N) without churning on array-identity changes that would re-suggest.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, unlinkedSections.length, matchCandidates.length]);

  // An unlinked or replaced section goes back on the list to link.
  const forgetLinked = (contextIds: string[]) => {
    setLinkedHere((prev) => {
      const next = new Set(prev);
      for (const id of contextIds) next.delete(id);
      return next;
    });
    setRowState((prev) => {
      const next = { ...prev };
      for (const id of contextIds) delete next[id];
      return next;
    });
  };

  const handleLink = async (section: SchoologySeenSection) => {
    const rosterId = selections[section.contextId];
    const roster = candidateRosters.find((r) => r.id === rosterId);
    if (!roster) {
      addToast('Pick one of your classes first.', 'info');
      return;
    }
    setRowState((p) => ({ ...p, [section.contextId]: 'linking' }));
    try {
      const res = await linkLtiCourse(functions, {
        contextId: section.contextId,
        sessionId: section.sessionId,
        kind: section.kind,
        ...(roster.classlinkClassId
          ? {
              classlinkClassId: roster.classlinkClassId,
              classlinkOrgId: roster.classlinkOrgId,
            }
          : { testClassId: roster.testClassId }),
        rosterId: roster.id,
      });
      // Mirror onto the roster so link state shows everywhere (best-effort —
      // the canonical link is the server doc that just succeeded).
      try {
        await syncRosterMirrors(
          rosters,
          roster.id,
          section.contextId,
          res.replacedIds,
          updateRoster
        );
      } catch {
        // The link landed; the local mirror can resync later.
      }
      setRowState((p) => ({ ...p, [section.contextId]: 'linked' }));
      setLinkedHere((prev) => new Set(prev).add(section.contextId));
      if (res.replacedIds?.length) forgetLinked(res.replacedIds);
      addToast(
        `Linked “${section.contextTitle ?? 'Schoology section'}” to ${roster.name}.${replacedNote(res.replaced)}`,
        'success'
      );
    } catch (err) {
      setRowState((p) => ({ ...p, [section.contextId]: 'error' }));
      addToast(
        err instanceof Error ? err.message : 'Failed to link the section.',
        'error'
      );
    }
  };

  const linkableNow = unlinkedSections.filter(
    (s) =>
      !!selections[s.contextId] &&
      rowState[s.contextId] !== 'linking' &&
      rowState[s.contextId] !== 'linked'
  );
  const handleLinkAll = async () => {
    for (const section of linkableNow) {
      // Sequential so one consent/error doesn't race the next; each is awaited.
      await handleLink(section);
    }
  };

  const header = (
    <div className="flex items-center gap-3 px-6 py-3.5 shrink-0 bg-brand-blue-primary text-white rounded-t-2xl">
      <span className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white/15 text-white">
        <GraduationCap size={20} />
      </span>
      <div className="min-w-0">
        <SectionLabel as="p" tone="onDarkStrong" space="none">
          Link to Schoology
        </SectionLabel>
        <h3 className="font-black text-base text-white truncate">
          Link your Schoology sections to classes
        </h3>
      </div>
    </div>
  );

  const footer = (
    <div className="flex items-center justify-between gap-2">
      <span className="text-xs text-slate-400">
        {findListShown && findCoursesEnabled && matchCandidates.length > 0
          ? null
          : `${unlinkedSections.length} section${unlinkedSections.length === 1 ? '' : 's'} to link`}
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onClose}
          {...tourAttr('schoology-link.cancel')}
          className="text-sm font-bold text-slate-500 hover:text-slate-700 px-4 py-2 rounded-lg transition-colors"
        >
          Done
        </button>
        {linkableNow.length > 1 && (
          <button
            type="button"
            // Disable while any row is mid-link so a second click can't kick off
            // a concurrent handleLinkAll (duplicate link calls / racing toasts).
            disabled={Object.values(rowState).some((s) => s === 'linking')}
            onClick={() => void handleLinkAll()}
            className="inline-flex items-center gap-2 text-sm font-bold text-white bg-brand-blue-primary hover:bg-brand-blue-dark px-4 py-2 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Link all ({linkableNow.length})
          </button>
        )}
      </div>
    </div>
  );

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      customHeader={header}
      footer={footer}
      maxWidth="max-w-lg"
      ariaLabel="Link to Schoology"
    >
      <div className="py-4 space-y-3">
        {findCoursesEnabled && matchCandidates.length > 0 && (
          <SchoologyFindCourses
            rosters={rosters}
            addToast={addToast}
            updateRoster={updateRoster}
            onReplaced={forgetLinked}
            onListShown={setFindListShown}
          />
        )}
        {pasteLinkEnabled && candidateRosters.length > 0 && (
          <SchoologyPasteLink
            rosters={candidateRosters}
            addToast={addToast}
            updateRoster={updateRoster}
            allRosters={rosters}
            onReplaced={forgetLinked}
          />
        )}
        {pasteLinkEnabled && (
          <SchoologyLinkedCourses
            links={courseLinks}
            rosters={rosters}
            addToast={addToast}
            updateRoster={updateRoster}
            onUnlinked={(id) => forgetLinked([id])}
          />
        )}
        {candidateRosters.length === 0 ? (
          <p className="text-sm text-slate-500 py-6 text-center">
            Import your classes from ClassLink first — Schoology sections link
            to a ClassLink class.
          </p>
        ) : unlinkedSections.length === 0 ? (
          pasteLinkEnabled ? null : (
            <div className="py-8 text-center space-y-2">
              <Check size={28} className="mx-auto text-emerald-500" />
              <p className="text-sm font-semibold text-slate-700">
                All your Schoology sections are linked.
              </p>
              <p className="text-xs text-slate-400">
                Open SpartBoard in a Schoology course once and it’ll appear here
                to link.
              </p>
            </div>
          )
        ) : (
          unlinkedSections.map((section, i) => {
            const state = rowState[section.contextId] ?? 'idle';
            const hint = hints[section.contextId];
            return (
              <div
                key={section.contextId}
                {...tourFieldAttr(
                  'schoology-link.section-row',
                  'schoology-link',
                  `row-${i + 1}`
                )}
                className="rounded-lg border border-slate-200 p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-800 truncate">
                    {section.contextTitle ?? 'Schoology section'}
                  </span>
                  {state === 'linked' && (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600">
                      <Check size={14} /> Linked
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <select
                    aria-label={`Class for ${section.contextTitle ?? 'Schoology section'}`}
                    value={selections[section.contextId] ?? ''}
                    disabled={state === 'linking' || state === 'linked'}
                    onChange={(e) =>
                      setSelections((p) => ({
                        ...p,
                        [section.contextId]: e.target.value,
                      }))
                    }
                    className="flex-1 px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-800 text-sm focus:outline-hidden focus:ring-2 focus:ring-brand-blue-primary/40 disabled:opacity-50"
                  >
                    <option value="">Choose a class…</option>
                    {candidateRosters.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleLink(section)}
                    disabled={
                      !selections[section.contextId] ||
                      state === 'linking' ||
                      state === 'linked'
                    }
                    {...tourFieldAttr(
                      'schoology-link.link',
                      'schoology-link',
                      `row-${i + 1}`
                    )}
                    className="inline-flex items-center gap-1.5 text-sm font-bold text-white bg-brand-blue-primary hover:bg-brand-blue-dark px-3 py-2 rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
                  >
                    {state === 'linking' && (
                      <Loader2 size={14} className="animate-spin" />
                    )}
                    {state === 'linked' ? 'Linked' : 'Link'}
                  </button>
                </div>
                {hint?.ambiguous && state !== 'linked' && (
                  <p className="flex items-start gap-1.5 text-xs text-amber-600">
                    <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                    More than one class looks similar — double-check the pick.
                  </p>
                )}
              </div>
            );
          })
        )}
      </div>
    </Modal>
  );
};
