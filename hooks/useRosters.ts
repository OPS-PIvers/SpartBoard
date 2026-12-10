import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  collection,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  query,
  orderBy,
} from 'firebase/firestore';
import { deleteField } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { User } from 'firebase/auth';
import {
  ClassRoster,
  ClassRosterMeta,
  QuizSupport,
  RosterGroup,
  RosterSyncSummary,
  RubricSnapshot,
  Student,
  StudentOverride,
} from '@/types';
import { db, functions, isAuthBypass } from '@/config/firebase';
import {
  useCarryInRosterDefaults,
  useTeacherSharedAccommodations,
} from './useTeacherSharedAccommodations';
import { withSharedAccommodations } from '@/utils/supportStaff/sharedAccommodations';
import { useGoogleDrive } from '@/hooks/useGoogleDrive';
import { getLocalIsoDate } from '@/utils/localDate';
import { mapWithConcurrency } from '@/utils/mapWithConcurrency';
import { assignPins } from '@/utils/rosterPins';
import { viewAsAuditCreated, viewAsDirectSave } from '@/utils/viewAsAudit';
import {
  runAuditedWrite,
  viewAsSuppressesBackgroundWrites,
} from '@/utils/viewAsTab';
import { collapseTestSuffix } from '@/utils/testClassSuffix';
import { noDriveMessage } from '@/utils/viewAsDrive';
import { parseGroupReminder, parseGroupSymbol } from '@/utils/groupReminders';
import { syncGroupEmailAlerts } from '@/utils/groupEmailAlerts';
import { refreshVerifiedClassesIfStale } from '@/utils/verifiedClassesRefresh';
import { DevProdDriveWriteError } from '@/utils/devDriveWriteGuard';

/**
 * Phase 3 — rebuild the per-roster pin_index sidecar after a roster save.
 *
 * Posts every (period, pin, classlinkSourcedId) tuple from the saved
 * student list to `commitRosterPinIndexV1`, which writes the non-PII
 * `/users/{uid}/rosters/{rosterId}/pin_index/*` docs that pinLoginV1
 * later reads to bridge a PIN-joining student into the same uid space
 * SSO produces. Skips silently for local rosters (no
 * classLinkSourcedId on any student); the cloud function also short-
 * circuits there. Best-effort: a failure logs and returns — the roster
 * save itself has already succeeded, and the next save will retry.
 */
// Runs one roster's index rebuilds in order, so an older one never lands last.
const pinIndexQueue = new Map<string, Promise<void>>();

function syncRosterPinIndex(
  rosterId: string,
  rosterName: string,
  students: Student[]
): Promise<void> {
  const run = (pinIndexQueue.get(rosterId) ?? Promise.resolve())
    .catch(() => undefined)
    .then(() => syncRosterPinIndexNow(rosterId, rosterName, students));
  pinIndexQueue.set(rosterId, run);
  void run.finally(() => {
    if (pinIndexQueue.get(rosterId) === run) pinIndexQueue.delete(rosterId);
  });
  return run;
}

async function syncRosterPinIndexNow(
  rosterId: string,
  rosterName: string,
  students: Student[]
): Promise<void> {
  const entries = students
    .filter(
      (s) =>
        typeof s.classLinkSourcedId === 'string' &&
        s.classLinkSourcedId.length > 0 &&
        typeof s.pin === 'string' &&
        s.pin.length > 0
    )
    .map((s) => ({
      period: rosterName,
      pin: s.pin,
      classlinkSourcedId: s.classLinkSourcedId as string,
      ...(s.formerPins?.length ? { formerPins: s.formerPins } : {}),
    }));

  if (entries.length === 0) {
    // Local rosters — no SSO bridge possible. The function itself
    // tolerates an empty `entries` and a missing classlinkClassId,
    // but skipping the round-trip is cheaper.
    return;
  }

  try {
    const callable = httpsCallable<
      { rosterId: string; entries: typeof entries; retiredPinsComplete: true },
      {
        wrote: number;
        deleted: number;
        skippedMalformed?: number;
        skippedReason?: string;
      }
    >(functions, 'commitRosterPinIndexV1');
    const res = await callable({
      rosterId,
      entries,
      retiredPinsComplete: true,
    });
    // Server-side input validation may silently drop entries with
    // malformed shape (typo'd ClassLink id, missing pin). Surface
    // any such drops to the console so a teacher debugging "why
    // can't this student SSO-bridge" has a breadcrumb to follow.
    // Not a toast: the data is still saved, the affected student
    // just falls back to legacy PIN — same as before Phase 3.
    if (res.data.skippedMalformed && res.data.skippedMalformed > 0) {
      console.warn(
        `[useRosters] commitRosterPinIndexV1 dropped ${res.data.skippedMalformed} malformed entries on roster ${rosterId}`
      );
    }
  } catch (err) {
    console.warn('[useRosters] commitRosterPinIndexV1 failed:', err);
  }
}

/** Best-effort: a deleted roster's retired PINs stop blocking joins (server checks the roster doc is gone). */
async function clearRosterRetiredPins(rosterId: string): Promise<void> {
  try {
    await httpsCallable(
      functions,
      'commitRosterPinIndexV1'
    )({ rosterId, entries: [], rosterDeleted: true });
  } catch (err) {
    console.warn('[useRosters] clearing retired PINs failed:', err);
  }
}

/**
 * Parse a raw record (from Drive JSON or Firestore doc) into a Student.
 * Returns null if required fields are missing or malformed. Centralized here so
 * all load paths pick up new optional fields (e.g., classLinkSourcedId) at once.
 */
function parseRawStudent(raw: unknown): Student | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Record<string, unknown>;
  if (
    typeof s.id !== 'string' ||
    typeof s.firstName !== 'string' ||
    typeof s.lastName !== 'string'
  ) {
    return null;
  }
  const base: Student = {
    id: s.id,
    firstName: s.firstName,
    lastName: s.lastName,
    pin: typeof s.pin === 'string' ? s.pin : '',
  };
  if (Array.isArray(s.formerPins)) {
    const pins = s.formerPins.filter(
      (pin): pin is string => typeof pin === 'string' && pin !== ''
    );
    if (pins.length > 0) base.formerPins = pins;
  }
  if (typeof s.formerPinsAt === 'number' && Number.isFinite(s.formerPinsAt)) {
    base.formerPinsAt = s.formerPinsAt;
  }
  if (typeof s.classLinkSourcedId === 'string') {
    base.classLinkSourcedId = s.classLinkSourcedId;
  }
  if (typeof s.email === 'string' && s.email.trim() !== '') {
    base.email = s.email;
  }
  if (Array.isArray(s.restrictedStudentIds)) {
    const ids = s.restrictedStudentIds.filter(
      (id): id is string => typeof id === 'string'
    );
    if (ids.length > 0) base.restrictedStudentIds = ids;
  }
  return base;
}

/**
 * In-memory shape of a roster's Drive JSON file body (M17 A4). Version 2 wraps
 * students in an envelope alongside groups and standing accommodation
 * defaults; version 1 (legacy) is a bare `Student[]` array — see
 * `parseRosterFileBody` for the back-compat reader.
 */
export interface RosterFileContent {
  students: Student[];
  groups: RosterGroup[];
  defaultOverridesByStudentId: Record<string, StudentOverride>;
  /**
   * What the nightly ClassLink sync last changed. Written server-side and
   * carried through read/prune/write untouched — it holds student names, so it
   * lives here rather than on the PII-free Firestore roster doc.
   */
  lastSync?: RosterSyncSummary;
}

const emptyRosterFileExtras = (): Pick<
  RosterFileContent,
  'groups' | 'defaultOverridesByStudentId'
> => ({ groups: [], defaultOverridesByStudentId: {} });

function parseRosterGroup(raw: unknown): RosterGroup | null {
  if (!raw || typeof raw !== 'object') return null;
  const g = raw as Record<string, unknown>;
  if (typeof g.id !== 'string' || typeof g.name !== 'string') return null;
  const studentIds = Array.isArray(g.studentIds)
    ? g.studentIds.filter((id): id is string => typeof id === 'string')
    : [];
  const symbol = parseGroupSymbol(g.symbol);
  const reminder = parseGroupReminder(g.reminder);
  return {
    id: g.id,
    name: g.name,
    studentIds,
    ...(typeof g.inGroupMaker === 'boolean'
      ? { inGroupMaker: g.inGroupMaker }
      : {}),
    ...(symbol ? { symbol } : {}),
    ...(reminder ? { reminder } : {}),
  };
}

/** Keep in sync with `LANGUAGE_TAG_RE` in `functions/src/languageTag.ts`. */
const LANGUAGE_TAG_RE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
/** BCP-47 practical maximum; caps an unbounded string before it reaches Firestore. */
const LANGUAGE_TAG_MAX = 35;

/**
 * Validates an embedded rubric snapshot from Drive JSON. Only the fields
 * `RubricSnapshot` declares required are checked — enough that a consumer can
 * safely reach for `criteria` — and anything malformed is dropped here rather
 * than thrown on at read time.
 */
function parseRubricSnapshot(raw: unknown): RubricSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.title !== 'string') return null;
  if (!Array.isArray(r.criteria)) return null;
  if (typeof r.createdAt !== 'number' || typeof r.updatedAt !== 'number') {
    return null;
  }
  return raw as RubricSnapshot;
}

// Shape only; the server sanitizer checks lengths and URLs again at assign.
function parseSupports(raw: unknown): QuizSupport[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: QuizSupport[] = [];
  for (const item of raw.slice(0, 5)) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Record<string, unknown>;
    if (typeof s.title !== 'string' || !s.title.trim()) continue;
    if (s.kind === 'text' && typeof s.text === 'string')
      out.push({ kind: 'text', title: s.title, text: s.text });
    else if (s.kind === 'link' && typeof s.url === 'string')
      out.push({ kind: 'link', title: s.title, url: s.url });
    else if (s.kind === 'drive' && typeof s.fileId === 'string')
      out.push({ kind: 'drive', title: s.title, fileId: s.fileId });
  }
  return out.length > 0 ? out : undefined;
}

function parseStudentOverride(raw: unknown): StudentOverride | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const override: StudentOverride = {};
  if (
    o.timeMultiplier === 1.5 ||
    o.timeMultiplier === 2 ||
    o.timeMultiplier === 'unlimited'
  ) {
    override.timeMultiplier = o.timeMultiplier;
  }
  if (Array.isArray(o.questionIds)) {
    override.questionIds = o.questionIds.filter(
      (id): id is string => typeof id === 'string'
    );
  }
  if (
    o.hiddenOptionIdsByQuestion &&
    typeof o.hiddenOptionIdsByQuestion === 'object'
  ) {
    // Drive JSON is externally mutable — drop entries that aren't string arrays
    // rather than trusting the shape downstream.
    const hidden: Record<string, string[]> = {};
    for (const [questionId, ids] of Object.entries(
      o.hiddenOptionIdsByQuestion as Record<string, unknown>
    )) {
      if (!Array.isArray(ids)) continue;
      hidden[questionId] = ids.filter(
        (id): id is string => typeof id === 'string'
      );
    }
    override.hiddenOptionIdsByQuestion = hidden;
  }
  if (
    o.rubricOverrideByQuestion &&
    typeof o.rubricOverrideByQuestion === 'object'
  ) {
    const swaps: Record<string, RubricSnapshot | 'points'> = {};
    for (const [questionId, value] of Object.entries(
      o.rubricOverrideByQuestion as Record<string, unknown>
    )) {
      if (value === 'points') swaps[questionId] = 'points';
      else {
        const snapshot = parseRubricSnapshot(value);
        if (snapshot) swaps[questionId] = snapshot;
      }
    }
    override.rubricOverrideByQuestion = swaps;
  }
  if (
    typeof o.tabWarningThreshold === 'number' ||
    o.tabWarningThreshold === 'off'
  ) {
    override.tabWarningThreshold = o.tabWarningThreshold;
  }
  if (typeof o.tabAwayLimit === 'number' || o.tabAwayLimit === 'off') {
    override.tabAwayLimit = o.tabAwayLimit;
  }
  if (o.readAloud === true) override.readAloud = true;
  if (o.speechToText === true) override.speechToText = true;
  if (o.answerChoices === 2 || o.answerChoices === 3)
    override.answerChoices = o.answerChoices;
  if (o.modifiedQuestions === true) override.modifiedQuestions = true;
  if (o.modifiedQuestions === true && o.modificationLevel === 2)
    override.modificationLevel = 2;
  const supports = parseSupports(o.supports);
  if (supports) override.supports = supports;
  if (typeof o.blockCopyPaste === 'boolean')
    override.blockCopyPaste = o.blockCopyPaste;
  if (o.skipSchoolProfile === true) override.skipSchoolProfile = true;
  if (typeof o.openAt === 'number') override.openAt = o.openAt;
  if (typeof o.closeAt === 'number') override.closeAt = o.closeAt;
  // Shape only, mirroring the server sanitizer; membership is enforced downstream.
  if (typeof o.language === 'string') {
    const lang = o.language.trim();
    if (lang.length <= LANGUAGE_TAG_MAX && LANGUAGE_TAG_RE.test(lang))
      override.language = lang;
  }
  return override;
}

/**
 * Parses a roster Drive file's raw JSON payload, accepting both the legacy
 * bare `Student[]` body (v1) and the versioned `{version:2, ...}` envelope
 * (v2, M17 A4). Always returns the v2-shaped in-memory content; the writer
 * (`uploadRosterFileToDrive`) always re-serializes as v2 on next save.
 */
/**
 * Reads the nightly sync's change summary off a Drive roster body. Returns a
 * spreadable partial so an absent or malformed block simply contributes
 * nothing rather than writing `lastSync: undefined` into the file.
 */
function parseSyncSummary(raw: unknown): { lastSync?: RosterSyncSummary } {
  if (!raw || typeof raw !== 'object') return {};
  const s = raw as Record<string, unknown>;
  const isNameList = (v: unknown): v is string[] =>
    Array.isArray(v) && v.every((n) => typeof n === 'string');
  if (
    typeof s.at !== 'number' ||
    !isNameList(s.added) ||
    !isNameList(s.removed)
  ) {
    return {};
  }
  return { lastSync: { at: s.at, added: s.added, removed: s.removed } };
}

export function parseRosterFileBody(parsed: unknown): RosterFileContent {
  if (Array.isArray(parsed)) {
    const students = parsed
      .map(parseRawStudent)
      .filter((s): s is Student => s !== null);
    return { students, ...emptyRosterFileExtras() };
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const body = parsed as Record<string, unknown>;
    if (Array.isArray(body.students)) {
      const students = body.students
        .map(parseRawStudent)
        .filter((s): s is Student => s !== null);
      const groups = Array.isArray(body.groups)
        ? body.groups
            .map(parseRosterGroup)
            .filter((g): g is RosterGroup => g !== null)
        : [];
      const defaultOverridesByStudentId: Record<string, StudentOverride> = {};
      if (
        body.defaultOverridesByStudentId &&
        typeof body.defaultOverridesByStudentId === 'object'
      ) {
        for (const [studentId, rawOverride] of Object.entries(
          body.defaultOverridesByStudentId as Record<string, unknown>
        )) {
          const override = parseStudentOverride(rawOverride);
          if (override) defaultOverridesByStudentId[studentId] = override;
        }
      }
      return {
        students,
        groups,
        defaultOverridesByStudentId,
        ...parseSyncSummary(body.lastSync),
      };
    }
  }
  throw new Error(
    'Drive roster file is not a valid students array or envelope'
  );
}

/**
 * Drops group memberships and standing overrides referencing student ids no
 * longer present in `students` (M17 A4). Runs on every write — covers both a
 * manual student delete and a ClassLink re-sync's stamped/appended ids
 * (dangling ids would otherwise silently shrink select-all targeting).
 */
function pruneRosterFileContent(content: RosterFileContent): RosterFileContent {
  const validIds = new Set(content.students.map((s) => s.id));
  const groups = content.groups.map((g) => ({
    ...g,
    studentIds: g.studentIds.filter((id) => validIds.has(id)),
  }));
  const defaultOverridesByStudentId: Record<string, StudentOverride> = {};
  for (const [studentId, override] of Object.entries(
    content.defaultOverridesByStudentId
  )) {
    if (validIds.has(studentId))
      defaultOverridesByStudentId[studentId] = override;
  }
  return {
    students: content.students,
    groups,
    defaultOverridesByStudentId,
    // Carried verbatim: a teacher save must not erase the nightly sync's
    // record of what it changed.
    ...(content.lastSync ? { lastSync: content.lastSync } : {}),
  };
}

/**
 * Bounded concurrency for the per-roster Drive fan-out in buildRosters.
 *
 * buildRosters fans one Drive download out per roster; an unbounded Promise.all
 * over a teacher with many ClassLink sections fires every request in the same
 * tick and trips Drive's per-user rate limit (429), cascading into roster load
 * failures. A small fixed pool (via mapWithConcurrency) keeps a steady, polite
 * request rate while still loading rosters in parallel.
 *
 * Exported for unit testing the bound; production code uses it only via
 * buildRosters.
 */
export const ROSTER_DRIVE_CONCURRENCY = 4;

/**
 * Drive folder path for per-roster student files.
 * Structure: SpartBoard/Data/Rosters/{rosterId}.json → Student[]
 */
const ROSTER_DRIVE_FOLDER = 'Data/Rosters';

/**
 * localStorage key prefix used to track whether the one-time PII migration
 * (moving students[] from Firestore docs into Drive files) has run.
 * Scoped per-user (appended with user.uid) so that multiple users sharing
 * the same browser profile each get their own migration flag.
 */
const MIGRATION_KEY_PREFIX = 'spart_roster_pii_migrated_v1';

// ─── Mock store (auth-bypass mode) ────────────────────────────────────────────

/**
 * Singleton pattern for mock roster storage in bypass mode.
 * Students are stored in memory alongside roster metadata.
 */
class MockRosterStore {
  private static instance: MockRosterStore;
  private rosters: ClassRoster[] = [];
  private listeners = new Set<(rosters: ClassRoster[]) => void>();

  private constructor() {
    // Singleton — use getInstance()
  }

  static getInstance(): MockRosterStore {
    if (!MockRosterStore.instance) {
      MockRosterStore.instance = new MockRosterStore();
    }
    return MockRosterStore.instance;
  }

  getRosters(): ClassRoster[] {
    return [...this.rosters].sort((a, b) => a.name.localeCompare(b.name));
  }

  addRoster(
    id: string,
    name: string,
    students: Student[],
    meta?: Partial<Omit<ClassRoster, 'id' | 'name' | 'students'>>
  ): void {
    const withPins = assignPins(students);
    const newRoster: ClassRoster = {
      id,
      name,
      students: withPins,
      driveFileId: null,
      studentCount: withPins.length,
      createdAt: Date.now(),
      ...meta,
    };
    this.rosters.push(newRoster);
    this.notifyListeners();
  }

  updateRoster(id: string, updates: Partial<ClassRoster>): void {
    const index = this.rosters.findIndex((r) => r.id === id);
    if (index >= 0) {
      const updated = { ...this.rosters[index], ...updates };
      if (updates.students !== undefined) {
        updated.students = assignPins(updates.students);
        updated.studentCount = updated.students.length;
      }
      // Same three-field condition as the real updateRoster path, so bypass
      // mode doesn't diverge once defaultOverridesByStudentId gets a writer.
      if (
        updates.students !== undefined ||
        updates.groups !== undefined ||
        updates.defaultOverridesByStudentId !== undefined
      ) {
        const pruned = pruneRosterFileContent({
          students: updated.students,
          groups: updated.groups ?? [],
          defaultOverridesByStudentId:
            updated.defaultOverridesByStudentId ?? {},
        });
        updated.groups = pruned.groups;
        updated.defaultOverridesByStudentId =
          pruned.defaultOverridesByStudentId;
      }
      this.rosters[index] = updated;
      this.notifyListeners();
    }
  }

  setAbsent(id: string, studentIds: string[]): void {
    const index = this.rosters.findIndex((r) => r.id === id);
    if (index >= 0) {
      this.rosters[index] = {
        ...this.rosters[index],
        absent: { date: getLocalIsoDate(), studentIds },
      };
      this.notifyListeners();
    }
  }

  deleteRoster(id: string): void {
    const index = this.rosters.findIndex((r) => r.id === id);
    if (index >= 0) {
      this.rosters.splice(index, 1);
      this.notifyListeners();
    }
  }

  addListener(callback: (rosters: ClassRoster[]) => void): void {
    this.listeners.add(callback);
  }

  removeListener(callback: (rosters: ClassRoster[]) => void): void {
    this.listeners.delete(callback);
  }

  private notifyListeners(): void {
    const sorted = this.getRosters();
    this.listeners.forEach((callback) => callback(sorted));
  }

  reset(): void {
    this.rosters = [];
    this.listeners.clear();
  }
}

const mockRosterStore = MockRosterStore.getInstance();

// ─── Firestore validation ──────────────────────────────────────────────────────

/**
 * Validates and normalises a raw Firestore document into ClassRosterMeta.
 * Note: the `students` field is intentionally ignored — it lives in Drive.
 */
const validateRosterMeta = (
  id: string,
  data: unknown
): ClassRosterMeta | null => {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (typeof d.name !== 'string') return null;

  const meta: ClassRosterMeta = {
    id,
    // D48 — display-only repair of names the old test-class import doubled.
    name: collapseTestSuffix(d.name),
    driveFileId: typeof d.driveFileId === 'string' ? d.driveFileId : null,
    studentCount: typeof d.studentCount === 'number' ? d.studentCount : 0,
    createdAt: typeof d.createdAt === 'number' ? d.createdAt : Date.now(),
  };
  if (d.absent && typeof d.absent === 'object') {
    const a = d.absent as Record<string, unknown>;
    if (
      typeof a.date === 'string' &&
      Array.isArray(a.studentIds) &&
      a.studentIds.every((id) => typeof id === 'string')
    ) {
      meta.absent = {
        date: a.date,
        studentIds: a.studentIds,
      };
    }
  }
  if (d.origin === 'classlink' || d.origin === 'local') {
    meta.origin = d.origin;
  }
  if (typeof d.classlinkClassId === 'string') {
    meta.classlinkClassId = d.classlinkClassId;
  }
  if (typeof d.classlinkClassCode === 'string') {
    meta.classlinkClassCode = d.classlinkClassCode;
  }
  if (typeof d.classlinkSubject === 'string') {
    meta.classlinkSubject = d.classlinkSubject;
  }
  if (typeof d.classlinkOrgId === 'string') {
    meta.classlinkOrgId = d.classlinkOrgId;
  }
  if (typeof d.classlinkSyncedAt === 'number') {
    meta.classlinkSyncedAt = d.classlinkSyncedAt;
  }
  if (
    Array.isArray(d.classlinkPeriods) &&
    d.classlinkPeriods.every((p) => typeof p === 'string')
  ) {
    meta.classlinkPeriods = d.classlinkPeriods;
  }
  if (typeof d.testClassId === 'string') {
    meta.testClassId = d.testClassId;
  }
  // The Schoology section this roster is linked to (Item D). Mirrors the
  // canonical lti_course_links doc; must round-trip on read or the linking UI
  // (nudge / SidebarClasses / LinkSchoologyModal) treats a linked section as
  // unlinked forever.
  if (typeof d.ltiContextId === 'string') {
    meta.ltiContextId = d.ltiContextId;
  }
  if (typeof d.googleClassroomCourseId === 'string') {
    meta.googleClassroomCourseId = d.googleClassroomCourseId;
  }
  if (d.classlinkSyncSummary && typeof d.classlinkSyncSummary === 'object') {
    const c = d.classlinkSyncSummary as Record<string, unknown>;
    if (
      typeof c.at === 'number' &&
      typeof c.addedCount === 'number' &&
      typeof c.removedCount === 'number'
    ) {
      meta.classlinkSyncSummary = {
        at: c.at,
        addedCount: c.addedCount,
        removedCount: c.removedCount,
      };
    }
  }
  if (d.classlinkSyncBlocked && typeof d.classlinkSyncBlocked === 'object') {
    const b = d.classlinkSyncBlocked as Record<string, unknown>;
    if (
      (b.reason === 'empty-upstream' || b.reason === 'mass-removal') &&
      typeof b.at === 'number'
    ) {
      meta.classlinkSyncBlocked = { reason: b.reason, at: b.at };
    }
  }
  if (d.bellPeriod && typeof d.bellPeriod === 'object') {
    const b = d.bellPeriod as Record<string, unknown>;
    if (typeof b.buildingId === 'string' && typeof b.periodId === 'string') {
      meta.bellPeriod = { buildingId: b.buildingId, periodId: b.periodId };
    }
  }
  if (d.retiredPinsAt && typeof d.retiredPinsAt === 'object') {
    const at: Record<string, number> = {};
    for (const [seg, ms] of Object.entries(d.retiredPinsAt)) {
      if (typeof ms === 'number' && Number.isFinite(ms)) at[seg] = ms;
    }
    if (Object.keys(at).length > 0) meta.retiredPinsAt = at;
  }
  return meta;
};

/**
 * Optional provenance metadata accepted by `addRoster`. Passed through to the
 * Firestore doc so assignment pickers can treat an imported roster as the
 * single source of truth. Carries the ClassLink fields for real ClassLink
 * imports and `testClassId` for admin test-class imports — both feed
 * `deriveTargetsFromRosterList` to populate session `classIds[]`.
 */
export type RosterCreateMeta = Pick<
  ClassRosterMeta,
  | 'origin'
  | 'classlinkClassId'
  | 'classlinkClassCode'
  | 'classlinkSubject'
  | 'classlinkOrgId'
  | 'classlinkSyncedAt'
  | 'classlinkPeriods'
  | 'testClassId'
  | 'bellPeriod'
>;

/** Drive-file fields a new roster can start with (the dev sample data seeds teams and accommodations). */
export type RosterCreateExtras = Partial<
  Pick<RosterFileContent, 'groups' | 'defaultOverridesByStudentId'>
>;

// ─── Hook ──────────────────────────────────────────────────────────────────────

export const useRosters = (user: User | null) => {
  // In-memory rosters include the students array loaded from Drive.
  const [rosters, setRosters] = useState<ClassRoster[]>([]);
  // Keep a ref in sync with the latest rosters so handlers can read the
  // current value without adding `rosters` to their dependency arrays.
  const rostersRef = useRef<ClassRoster[]>(rosters);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers
  rostersRef.current = rosters;
  const { driveService } = useGoogleDrive();
  // A view-only board's or sub's class pick; never saved.
  const [viewerRosterId, setViewerRoster] = useState<string | null>(null);

  // Cache of rosterId → roster file content already loaded from Drive (avoids re-fetching)
  const studentsCacheRef = useRef<Map<string, RosterFileContent>>(new Map());
  // Roster metadata from Firestore snapshot (no students)
  const metaListRef = useRef<ClassRosterMeta[]>([]);
  // Tracks the last-seen driveFileId per roster to detect changes for cache busting
  const prevDriveFileIdRef = useRef<Map<string, string | null>>(new Map());
  const prevSyncedAtRef = useRef<Map<string, number | undefined>>(new Map());

  // ─── Helper: upload the roster file envelope to Drive and return the file ID ──
  // Always writes the v2 envelope, even when read in from a legacy v1 file
  // (A4). Known limitation: whole-file overwrite with no ETag/If-Match
  // precondition — two tabs (or a save racing a ClassLink re-sync) editing
  // the same roster is last-write-wins (see `useRosters.ts` A4 note).

  const uploadRosterFileToDrive = useCallback(
    async (
      rosterId: string,
      content: RosterFileContent,
      existingFileId?: string | null
    ): Promise<string> => {
      if (!driveService) throw new Error('Drive not available');
      const pruned = pruneRosterFileContent(content);
      const body = { version: 2 as const, ...pruned };
      const blob = new Blob([JSON.stringify(body)], {
        type: 'application/json',
      });
      // Update in-place when we already have a Drive file to avoid orphaned files
      if (existingFileId) {
        try {
          await driveService.updateFileContent(existingFileId, blob);
          return existingFileId;
        } catch (err) {
          // On dev, a roster synced from the live site gets a dev copy (reused after a re-sync) and the caller repoints to it.
          if (!(err instanceof DevProdDriveWriteError)) throw err;
          const folderId =
            await driveService.getFolderPath(ROSTER_DRIVE_FOLDER);
          const [devCopy] = await driveService.listFiles(
            `name = '${rosterId}.json' and '${folderId}' in parents and trashed = false`
          );
          if (devCopy) {
            await driveService.updateFileContent(devCopy.id, blob);
            return devCopy.id;
          }
        }
      }
      const file = await driveService.uploadFile(
        blob,
        `${rosterId}.json`,
        ROSTER_DRIVE_FOLDER
      );
      return file.id;
    },
    [driveService]
  );

  // ─── Helper: load the roster file envelope from Drive by file ID ──────────

  const loadRosterFileFromDrive = useCallback(
    async (driveFileId: string): Promise<RosterFileContent> => {
      if (!driveService) {
        throw new Error('Drive service not available');
      }
      // Throw on failure so the caller can distinguish "genuinely empty
      // roster" from "load failed — retry later". Silently returning [] here
      // poisons the per-roster cache (see buildRosters) and blocks retries
      // after a token refresh.
      const blob = await driveService.downloadFile(driveFileId);
      const text = await blob.text();
      const parsed = JSON.parse(text) as unknown;
      let content: RosterFileContent;
      try {
        content = parseRosterFileBody(parsed);
      } catch {
        // A non-array/non-envelope payload means the Drive file is corrupt or
        // has been replaced with something unexpected. Treat it as a failure
        // rather than a zero-student roster so buildRosters' catch path
        // skips the cache write and retries on the next snapshot.
        throw new Error(
          `Drive roster file ${driveFileId} is not an array of students`
        );
      }
      return {
        ...content,
        students: assignPins(content.students, { randomForLinked: false }),
      };
    },
    [driveService]
  );

  // ─── Helper: merge metadata + Drive students into full ClassRoster[] ───────

  const buildRosters = useCallback(
    async (metaList: ClassRosterMeta[]): Promise<ClassRoster[]> => {
      // Bounded fan-out: cap concurrent Drive downloads so a teacher with many
      // sections doesn't burst-fire every request in one tick and trip Drive's
      // 429 rate limit. Ordering matches `metaList` exactly (see
      // mapWithConcurrency), so downstream callers see no behavior change.
      return mapWithConcurrency(
        metaList,
        ROSTER_DRIVE_CONCURRENCY,
        async (meta) => {
          let content: RosterFileContent = {
            students: [],
            ...emptyRosterFileExtras(),
          };
          let loadError: string | undefined;
          if (meta.driveFileId) {
            const cached = studentsCacheRef.current.get(meta.id);
            if (cached) {
              content = cached;
            } else if (driveService) {
              try {
                content = await loadRosterFileFromDrive(meta.driveFileId);
                // Only cache on successful load. Legitimate empty rosters
                // still get cached via this success path; transient failures
                // (stale token, network blip) fall through to the catch below
                // so the next snapshot / token refresh can retry.
                studentsCacheRef.current.set(meta.id, content);
              } catch (err) {
                console.error(
                  `Failed to load students for roster ${meta.id}:`,
                  err
                );
                // Do NOT cache the failure. Next snapshot / token refresh /
                // re-subscription will retry automatically. Surface the
                // failure on the roster so the UI can distinguish "0
                // students" from "students unavailable — check Drive".
                loadError =
                  err instanceof Error
                    ? err.message
                    : 'Failed to load roster from Drive';
              }
            } else {
              // Drive service unavailable (not yet signed in / token loading).
              // Flag the failure so the UI doesn't show a misleading empty
              // roster; next snapshot once driveService is ready will retry.
              loadError = noDriveMessage(
                'Google Drive not available — sign in to load roster'
              );
            }
          }
          const roster: ClassRoster = {
            ...meta,
            students: content.students,
            groups: content.groups,
            defaultOverridesByStudentId: content.defaultOverridesByStudentId,
          };
          if (loadError) roster.loadError = loadError;
          return roster;
        }
      );
    },
    [loadRosterFileFromDrive, driveService]
  );

  // ─── One-time migration: move students[] from Firestore docs to Drive ──────

  const runMigrationIfNeeded = useCallback(
    async (
      metaList: ClassRosterMeta[],
      rawSnapDocs: { id: string; data: () => unknown }[]
    ) => {
      if (!driveService || !user || viewAsSuppressesBackgroundWrites()) return;
      const migrationKey = `${MIGRATION_KEY_PREFIX}_${user.uid}`;
      if (localStorage.getItem(migrationKey)) return;

      let didMigrate = false;
      let hasFailures = false;

      for (const docSnap of rawSnapDocs) {
        const raw = docSnap.data() as Record<string, unknown>;

        // Only migrate docs that still have a students[] array in Firestore
        if (!Array.isArray(raw.students) || raw.students.length === 0) continue;

        const rawStudents = raw.students as unknown[];
        const students: Student[] = rawStudents
          .map(parseRawStudent)
          .filter((s): s is Student => s !== null);

        const withPins = assignPins(students);

        try {
          const driveFileId = await uploadRosterFileToDrive(docSnap.id, {
            students: withPins,
            ...emptyRosterFileExtras(),
          });
          await updateDoc(doc(db, 'users', user.uid, 'rosters', docSnap.id), {
            driveFileId,
            studentCount: withPins.length,
            students: deleteField(), // Remove PII from Firestore
          });
          studentsCacheRef.current.set(docSnap.id, {
            students: withPins,
            ...emptyRosterFileExtras(),
          });
          // Update local meta
          const idx = metaListRef.current.findIndex((m) => m.id === docSnap.id);
          if (idx >= 0) {
            metaListRef.current[idx] = {
              ...metaListRef.current[idx],
              driveFileId,
              studentCount: withPins.length,
            };
          }
          // Phase 3 — mirrors addRoster/updateRoster's pin_index sync, which this migration path was missing.
          const rosterName =
            typeof raw.name === 'string'
              ? raw.name
              : (metaListRef.current[idx]?.name ?? '');
          if (rosterName) {
            void syncRosterPinIndex(docSnap.id, rosterName, withPins);
          } else {
            // syncRosterPinIndex keys pin_index entries by roster name; without one there is nothing to bridge PIN login against.
            console.warn(
              `[PII Migration] Roster ${docSnap.id} has no name — skipped pin_index sync; re-save the roster to bridge PIN login`
            );
          }
          didMigrate = true;
          console.warn(
            `[PII Migration] Moved students for roster ${docSnap.id} to Drive`
          );
        } catch (err) {
          console.error(
            `[PII Migration] Failed for roster ${docSnap.id}:`,
            err
          );
          hasFailures = true;
        }
      }

      if (
        !hasFailures &&
        (didMigrate ||
          rawSnapDocs.every((d) => {
            const raw = d.data() as Record<string, unknown>;
            return !Array.isArray(raw.students) || raw.students.length === 0;
          }))
      ) {
        localStorage.setItem(migrationKey, '1');
      }
    },
    [driveService, user, uploadRosterFileToDrive]
  );

  // Keeps the server's verified class list current for class-targeted assigns.
  const verifiedRefreshUid = user && !isAuthBypass ? user.uid : null;
  useEffect(() => {
    if (verifiedRefreshUid)
      void refreshVerifiedClassesIfStale(verifiedRefreshUid);
  }, [verifiedRefreshUid]);

  // ─── Firestore snapshot listener ──────────────────────────────────────────

  useEffect(() => {
    if (!user) {
      const timer = setTimeout(() => setRosters([]), 0);
      return () => clearTimeout(timer);
    }

    if (isAuthBypass) {
      const callback = (updatedRosters: ClassRoster[]) =>
        setRosters(updatedRosters);
      mockRosterStore.addListener(callback);
      callback(mockRosterStore.getRosters());
      return () => mockRosterStore.removeListener(callback);
    }

    const rostersRef = collection(db, 'users', user.uid, 'rosters');
    const q = query(rostersRef, orderBy('name'));

    let innerUnsubscribe: (() => void) | null = null;

    let currentSnapshotId = 0;

    const handleSnapshot = (rawDocs: { id: string; data: () => unknown }[]) => {
      const snapshotId = ++currentSnapshotId;
      const metaList = rawDocs
        .map((d) => validateRosterMeta(d.id, d.data()))
        .filter((m): m is ClassRosterMeta => m !== null);

      metaListRef.current = metaList;

      // Invalidate cache for any roster whose driveFileId changed (including
      // null→id, id→null, or id→different-id scenarios), or that the nightly
      // ClassLink sync rewrote in place, so a long-open tab can't save stale PINs.
      for (const meta of metaList) {
        const cached = studentsCacheRef.current.get(meta.id);
        const prevFileId = prevDriveFileIdRef.current.get(meta.id) ?? null;
        const prevSyncedAt = prevSyncedAtRef.current.get(meta.id);
        if (
          cached &&
          (meta.driveFileId !== prevFileId ||
            meta.classlinkSyncedAt !== prevSyncedAt)
        ) {
          studentsCacheRef.current.delete(meta.id);
        }
        prevDriveFileIdRef.current.set(meta.id, meta.driveFileId);
        prevSyncedAtRef.current.set(meta.id, meta.classlinkSyncedAt);
      }

      // Run migration first, then build rosters. Sequencing avoids a race
      // where buildRosters reads stale Firestore metadata before migration has
      // written the driveFileIds back to each roster document.
      const runAsync = async () => {
        try {
          await runMigrationIfNeeded(metaList, rawDocs);
          const full = await buildRosters(metaList);
          // Only update state if this is still the most recent snapshot processing pass
          if (snapshotId === currentSnapshotId) {
            setRosters(full);
          }
        } catch (err) {
          console.error('Roster sync error:', err);
        }
      };
      void runAsync();
    };

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => handleSnapshot(snapshot.docs),
      (error) => {
        console.error('Roster subscription error:', error);
        if (error.code === 'failed-precondition') {
          innerUnsubscribe = onSnapshot(rostersRef, (innerSnapshot) =>
            handleSnapshot(innerSnapshot.docs)
          );
        }
      }
    );

    return () => {
      unsubscribe();
      if (innerUnsubscribe) innerUnsubscribe();
    };
  }, [user, buildRosters, runMigrationIfNeeded]);

  // ─── CRUD actions ─────────────────────────────────────────────────────────

  const addRoster = useCallback(
    async (
      name: string,
      students: Student[] = [],
      meta?: RosterCreateMeta,
      extras?: RosterCreateExtras
    ) => {
      if (!user) throw new Error('No user');

      if (isAuthBypass) {
        const id = 'mock-roster-id-' + Date.now();
        mockRosterStore.addRoster(id, name, students, { ...meta, ...extras });
        return id;
      }

      const withPins = assignPins(students);
      const fileContent = pruneRosterFileContent({
        students: withPins,
        ...emptyRosterFileExtras(),
        ...extras,
      });

      // Write metadata-only to Firestore first to get the document ID.
      // ClassLink metadata (origin, classlinkClassId, etc.) is spread in here
      // so the roster doc itself carries its provenance; individual students
      // continue to track their own classLinkSourcedId separately.
      const firestoreData: Omit<ClassRosterMeta, 'id'> = {
        name,
        driveFileId: null,
        studentCount: withPins.length,
        createdAt: Date.now(),
        ...meta,
      };
      const ref = await runAuditedWrite(() =>
        addDoc(collection(db, 'users', user.uid, 'rosters'), firestoreData)
      );
      void viewAsAuditCreated(ref);

      // Upload students to Drive (if Drive is available)
      if (driveService && withPins.length > 0) {
        try {
          const driveFileId = await uploadRosterFileToDrive(
            ref.id,
            fileContent
          );
          const rosterRef = doc(db, 'users', user.uid, 'rosters', ref.id);
          await viewAsDirectSave(rosterRef, ['driveFileId'], () =>
            updateDoc(rosterRef, { driveFileId })
          );
          studentsCacheRef.current.set(ref.id, fileContent);
        } catch (err) {
          console.error('Failed to upload roster students to Drive:', err);
          // Roster is still usable — Drive sync will retry next time
        }
      } else if (withPins.length > 0) {
        studentsCacheRef.current.set(ref.id, fileContent);
      }

      // Phase 3 — bridge PIN students into the SSO uid space by writing
      // the per-roster pin_index sidecar. Best-effort: a failure logs
      // and continues; the roster is already saved.
      void syncRosterPinIndex(ref.id, name, withPins);

      return ref.id;
    },
    [user, driveService, uploadRosterFileToDrive]
  );

  const updateRoster = useCallback(
    async (id: string, updates: Partial<ClassRoster>) => {
      if (!user) return;

      if (isAuthBypass) {
        mockRosterStore.updateRoster(id, updates);
        return;
      }

      // Separate roster-file-body fields (students, groups, defaults — Drive
      // only, M17 A4) from Firestore roster metadata.
      const { students, groups, defaultOverridesByStudentId, ...metaUpdates } =
        updates;

      if (
        students !== undefined ||
        groups !== undefined ||
        defaultOverridesByStudentId !== undefined
      ) {
        const existingMeta = metaListRef.current.find((m) => m.id === id);
        let cachedContent = studentsCacheRef.current.get(id);

        // A cold cache means "file contents unknown", not "empty". Carrying the
        // empty defaults forward would upload a whole-file overwrite that
        // deletes whichever fields the caller didn't pass (students on a
        // groups-only write, groups/overrides on a students-only write), so
        // hydrate from Drive first and abort if that fails.
        if (cachedContent === undefined) {
          if (!existingMeta?.driveFileId) {
            // No Drive file yet ⇒ nothing has ever been uploaded, so empty is
            // genuinely correct rather than unknown.
            cachedContent = { students: [], ...emptyRosterFileExtras() };
          } else if (!driveService) {
            throw new Error(
              `Cannot update roster ${id}: Drive is unavailable and its saved contents are not loaded`
            );
          } else {
            cachedContent = await loadRosterFileFromDrive(
              existingMeta.driveFileId
            );
            studentsCacheRef.current.set(id, cachedContent);
          }
        }

        const previousContent = cachedContent ?? {
          students: [],
          ...emptyRosterFileExtras(),
        };
        const withPins =
          students !== undefined
            ? assignPins(students)
            : previousContent.students;
        const nextContent = pruneRosterFileContent({
          students: withPins,
          groups: groups ?? previousContent.groups,
          defaultOverridesByStudentId:
            defaultOverridesByStudentId ??
            previousContent.defaultOverridesByStudentId,
          // Forwarded explicitly: a teacher edit must not erase the nightly
          // sync's record of what it last changed.
          ...(previousContent.lastSync
            ? { lastSync: previousContent.lastSync }
            : {}),
        });

        // Optimistically update cache
        studentsCacheRef.current.set(id, nextContent);

        // Reflect in local state immediately
        setRosters((prev) =>
          prev.map((r) =>
            r.id === id
              ? {
                  ...r,
                  students: nextContent.students,
                  studentCount: nextContent.students.length,
                  groups: nextContent.groups,
                  defaultOverridesByStudentId:
                    nextContent.defaultOverridesByStudentId,
                }
              : r
          )
        );

        // Upload to Drive (update in-place when a file already exists)
        if (driveService) {
          try {
            const driveFileId = await uploadRosterFileToDrive(
              id,
              nextContent,
              existingMeta?.driveFileId
            );
            const rosterRef = doc(db, 'users', user.uid, 'rosters', id);
            const rosterUpdates = {
              ...metaUpdates,
              driveFileId,
              studentCount: nextContent.students.length,
            };
            await viewAsDirectSave(rosterRef, Object.keys(rosterUpdates), () =>
              updateDoc(rosterRef, rosterUpdates)
            );
            // Phase 3 — refresh the pin_index sidecar after a successful
            // Drive write. Uses the post-update name when the caller
            // renamed the roster, otherwise the existing meta's name.
            const rosterName =
              typeof metaUpdates.name === 'string' && metaUpdates.name
                ? metaUpdates.name
                : (existingMeta?.name ?? '');
            if (rosterName) {
              void syncRosterPinIndex(id, rosterName, nextContent.students);
            }
            if (groups !== undefined) {
              syncGroupEmailAlerts(user.uid, id, nextContent.groups).catch(
                (err) =>
                  console.error('Failed to sync group email alerts:', err)
              );
            }
          } catch (err) {
            console.error('Failed to upload updated roster to Drive:', err);
            // Revert optimistic updates
            studentsCacheRef.current.set(id, previousContent);
            setRosters((prev) =>
              prev.map((r) =>
                r.id === id
                  ? {
                      ...r,
                      students: previousContent.students,
                      studentCount: previousContent.students.length,
                      groups: previousContent.groups,
                      defaultOverridesByStudentId:
                        previousContent.defaultOverridesByStudentId,
                    }
                  : r
              )
            );
            throw new Error('Failed to save roster changes to Drive', {
              cause: err,
            });
          }
        } else {
          // Drive unavailable — update count in Firestore at least
          const rosterRef = doc(db, 'users', user.uid, 'rosters', id);
          const rosterUpdates = {
            ...metaUpdates,
            studentCount: nextContent.students.length,
          };
          await viewAsDirectSave(rosterRef, Object.keys(rosterUpdates), () =>
            updateDoc(rosterRef, rosterUpdates)
          );
        }
      } else if (Object.keys(metaUpdates).length > 0) {
        // No student/group/override changes — just update metadata fields
        const rosterRef = doc(db, 'users', user.uid, 'rosters', id);
        await viewAsDirectSave(rosterRef, Object.keys(metaUpdates), () =>
          updateDoc(rosterRef, metaUpdates)
        );
      }
    },
    [user, driveService, uploadRosterFileToDrive, loadRosterFileFromDrive]
  );

  /**
   * Appends groups without clobbering concurrent group edits.
   *
   * `updateRoster` writes the whole Drive file from the in-memory cache, so a
   * widget saving a group would drop whatever another tab (or the roster
   * editor) added since this tab loaded. This path re-reads the file first and
   * appends to the `groups[]` that is actually current. It is a narrower fix
   * than an ETag precondition, which every roster write still lacks (A4 note
   * above) — students and overrides here are carried from the same fresh read,
   * so this call never writes a stale version of them either.
   */
  const appendRosterGroupsNow = useCallback(
    async (rosterId: string, newGroups: RosterGroup[]) => {
      if (!user || newGroups.length === 0) return;

      if (isAuthBypass) {
        const existing = mockRosterStore
          .getRosters()
          .find((r) => r.id === rosterId);
        mockRosterStore.updateRoster(rosterId, {
          groups: [...(existing?.groups ?? []), ...newGroups],
        });
        return;
      }

      const existingMeta = metaListRef.current.find((m) => m.id === rosterId);
      let current: RosterFileContent;
      if (existingMeta?.driveFileId) {
        if (!driveService) {
          throw new Error(
            `Cannot save groups to roster ${rosterId}: Drive is unavailable`
          );
        }
        current = await loadRosterFileFromDrive(existingMeta.driveFileId);
      } else {
        // No Drive file ⇒ no concurrent writer to lose to, but the cache can
        // still hold real students (addRoster and updateRoster both populate
        // it when Drive was unavailable). Empty only when it is cold too.
        current = studentsCacheRef.current.get(rosterId) ?? {
          students: [],
          ...emptyRosterFileExtras(),
        };
      }

      const existingIds = new Set(current.groups.map((g) => g.id));
      const appended = newGroups.filter((g) => !existingIds.has(g.id));
      if (appended.length === 0) return;

      const nextContent = pruneRosterFileContent({
        ...current,
        groups: [...current.groups, ...appended],
      });

      studentsCacheRef.current.set(rosterId, nextContent);
      setRosters((prev) =>
        prev.map((r) =>
          r.id === rosterId
            ? {
                ...r,
                students: nextContent.students,
                studentCount: nextContent.students.length,
                groups: nextContent.groups,
                defaultOverridesByStudentId:
                  nextContent.defaultOverridesByStudentId,
              }
            : r
        )
      );

      if (!driveService) return;
      try {
        const driveFileId = await uploadRosterFileToDrive(
          rosterId,
          nextContent,
          existingMeta?.driveFileId
        );
        if (driveFileId !== existingMeta?.driveFileId) {
          await updateDoc(doc(db, 'users', user.uid, 'rosters', rosterId), {
            driveFileId,
          });
        }
      } catch (err) {
        console.error('Failed to append roster groups to Drive:', err);
        // Roll back to the re-read, not to whatever was cached before this
        // call — that value is the stale one this function exists to avoid,
        // and the next `updateRoster` would write the whole file from it.
        studentsCacheRef.current.set(rosterId, current);
        setRosters((prev) =>
          prev.map((r) =>
            r.id === rosterId
              ? {
                  ...r,
                  students: current.students,
                  studentCount: current.students.length,
                  groups: current.groups,
                  defaultOverridesByStudentId:
                    current.defaultOverridesByStudentId,
                }
              : r
          )
        );
        throw new Error('Failed to save groups to Drive', { cause: err });
      }
    },
    [user, driveService, uploadRosterFileToDrive, loadRosterFileFromDrive]
  );

  // One append per roster at a time, so two quick saves can't both re-read the same file and drop one.
  const appendChainRef = useRef(new Map<string, Promise<unknown>>());
  const appendRosterGroups = useCallback(
    (rosterId: string, newGroups: RosterGroup[]): Promise<void> => {
      const prev = appendChainRef.current.get(rosterId) ?? Promise.resolve();
      const next = prev
        .catch(() => undefined)
        .then(() => appendRosterGroupsNow(rosterId, newGroups));
      appendChainRef.current.set(rosterId, next);
      return next;
    },
    [appendRosterGroupsNow]
  );

  const setAbsentStudents = useCallback(
    async (rosterId: string, studentIds: string[]) => {
      if (!user) return;

      const payload = { date: getLocalIsoDate(), studentIds };

      if (isAuthBypass) {
        mockRosterStore.setAbsent(rosterId, studentIds);
        return;
      }

      // Read the current absent payload off a ref that's kept in sync with
      // state in the render body. This avoids the stale-closure problem of
      // reading `rosters` (which would require adding `rosters` to the
      // useCallback deps and re-allocating on every roster change) without
      // relying on side effects inside a functional state updater.
      const previousAbsent = rostersRef.current.find(
        (r) => r.id === rosterId
      )?.absent;

      // Optimistically update local state so the modal reflects the change
      // immediately, before the Firestore snapshot round-trips.
      setRosters((prev) =>
        prev.map((r) => (r.id === rosterId ? { ...r, absent: payload } : r))
      );

      try {
        const rosterRef = doc(db, 'users', user.uid, 'rosters', rosterId);
        await viewAsDirectSave(rosterRef, ['absent'], () =>
          updateDoc(rosterRef, { absent: payload })
        );
      } catch (err) {
        console.error('Failed to persist absent list:', err);
        // Only revert if no later toggle has replaced our optimistic value.
        setRosters((prev) =>
          prev.map((r) =>
            r.id === rosterId && r.absent === payload
              ? { ...r, absent: previousAbsent }
              : r
          )
        );
        throw err;
      }
    },
    [user]
  );

  const deleteRoster = useCallback(
    async (id: string) => {
      if (!user) return;

      if (isAuthBypass) {
        mockRosterStore.deleteRoster(id);
        if (viewerRosterId === id) setViewerRoster(null);
        return;
      }

      // Delete Drive file if we know its ID
      const meta = metaListRef.current.find((m) => m.id === id);
      if (meta?.driveFileId && driveService) {
        driveService.deleteFile(meta.driveFileId).catch((err) => {
          console.error('Failed to delete Drive roster file:', err);
        });
      }

      const rosterRef = doc(db, 'users', user.uid, 'rosters', id);
      await viewAsDirectSave(rosterRef, null, () => deleteDoc(rosterRef));
      void clearRosterRetiredPins(id);
      syncGroupEmailAlerts(user.uid, id, []).catch((err) =>
        console.error('Failed to clear group email alerts:', err)
      );
      studentsCacheRef.current.delete(id);
      if (viewerRosterId === id) setViewerRoster(null);
    },
    [user, viewerRosterId, setViewerRoster, driveService]
  );

  // S14/S15: attached students' defaults come from the shared sets support staff also edit.
  const sharedSets = useTeacherSharedAccommodations(user?.uid ?? null);
  useCarryInRosterDefaults(user?.uid ?? null, sharedSets, rosters);
  const visibleRosters = useMemo(
    () =>
      sharedSets
        ? rosters.map((r) => withSharedAccommodations(r, sharedSets))
        : rosters,
    [rosters, sharedSets]
  );

  return useMemo(
    () => ({
      rosters: visibleRosters,
      viewerRosterId,
      addRoster,
      updateRoster,
      deleteRoster,
      setViewerRoster,
      setAbsentStudents,
      appendRosterGroups,
    }),
    [
      visibleRosters,
      viewerRosterId,
      addRoster,
      updateRoster,
      deleteRoster,
      setViewerRoster,
      setAbsentStudents,
      appendRosterGroups,
    ]
  );
};
