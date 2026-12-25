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
import { stableStringify } from '@/utils/stableStringify';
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
    if (res.data.skippedMalformed && res.data.skippedMalformed > 0) {
      console.warn(
        `[useRosters] commitRosterPinIndexV1 dropped ${res.data.skippedMalformed} malformed entries on roster ${rosterId}`
      );
    }
  } catch (err) {
    console.warn('[useRosters] commitRosterPinIndexV1 failed:', err);
  }
}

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

export interface RosterFileContent {
  students: Student[];
  groups: RosterGroup[];
  defaultOverridesByStudentId: Record<string, StudentOverride>;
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

const LANGUAGE_TAG_RE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const LANGUAGE_TAG_MAX = 35;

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
  if (typeof o.language === 'string') {
    const lang = o.language.trim();
    if (lang.length <= LANGUAGE_TAG_MAX && LANGUAGE_TAG_RE.test(lang))
      override.language = lang;
  }
  return override;
}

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
    ...(content.lastSync ? { lastSync: content.lastSync } : {}),
  };
}

export const ROSTER_DRIVE_CONCURRENCY = 4;

const ROSTER_DRIVE_FOLDER = 'Data/Rosters';

const MIGRATION_KEY_PREFIX = 'spart_roster_pii_migrated_v1';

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

const validateRosterMeta = (
  id: string,
  data: unknown
): ClassRosterMeta | null => {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (typeof d.name !== 'string') return null;

  const meta: ClassRosterMeta = {
    id,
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
  if (typeof d.contentRev === 'string') {
    meta.contentRev = d.contentRev;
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

export type RosterCreateExtras = Partial<
  Pick<RosterFileContent, 'groups' | 'defaultOverridesByStudentId'>
>;

export const useRosters = (user: User | null) => {
  const [rosters, setRosters] = useState<ClassRoster[]>([]);
  const rostersRef = useRef<ClassRoster[]>(rosters);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers
  rostersRef.current = rosters;
  const { driveService } = useGoogleDrive();
  const [viewerRosterId, setViewerRoster] = useState<string | null>(null);

  const studentsCacheRef = useRef<Map<string, RosterFileContent>>(new Map());
  const cacheGenRef = useRef<Map<string, number>>(new Map());
  const metaListRef = useRef<ClassRosterMeta[]>([]);
  const prevDriveFileIdRef = useRef<Map<string, string | null>>(new Map());
  const prevSyncedAtRef = useRef<Map<string, number | undefined>>(new Map());
  const prevContentRevRef = useRef<Map<string, string | undefined>>(new Map());
  const ownContentRevsRef = useRef<Set<string>>(new Set());

  const setCachedContent = useCallback(
    (id: string, content: RosterFileContent) => {
      cacheGenRef.current.set(id, (cacheGenRef.current.get(id) ?? 0) + 1);
      studentsCacheRef.current.set(id, content);
    },
    []
  );

  const dropCachedContent = useCallback((id: string) => {
    cacheGenRef.current.set(id, (cacheGenRef.current.get(id) ?? 0) + 1);
    studentsCacheRef.current.delete(id);
  }, []);

  const nextContentRev = useCallback(() => {
    const rev = crypto.randomUUID();
    ownContentRevsRef.current.add(rev);
    return rev;
  }, []);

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
      if (existingFileId) {
        try {
          await driveService.updateFileContent(existingFileId, blob);
          return existingFileId;
        } catch (err) {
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

  const loadRosterFileFromDrive = useCallback(
    async (driveFileId: string): Promise<RosterFileContent> => {
      if (!driveService) {
        throw new Error('Drive service not available');
      }
      const blob = await driveService.downloadFile(driveFileId);
      const text = await blob.text();
      const parsed = JSON.parse(text) as unknown;
      let content: RosterFileContent;
      try {
        content = parseRosterFileBody(parsed);
      } catch {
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

  const buildRosters = useCallback(
    async (metaList: ClassRosterMeta[]): Promise<ClassRoster[]> => {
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
                const gen = cacheGenRef.current.get(meta.id) ?? 0;
                content = await loadRosterFileFromDrive(meta.driveFileId);
                if ((cacheGenRef.current.get(meta.id) ?? 0) === gen) {
                  studentsCacheRef.current.set(meta.id, content);
                } else {
                  content = studentsCacheRef.current.get(meta.id) ?? content;
                }
              } catch (err) {
                console.error(
                  `Failed to load students for roster ${meta.id}:`,
                  err
                );
                loadError =
                  err instanceof Error
                    ? err.message
                    : 'Failed to load roster from Drive';
              }
            } else {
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

  const runMigrationIfNeeded = useCallback(
    async (
      _metaList: ClassRosterMeta[],
      rawSnapDocs: { id: string; data: () => unknown }[]
    ) => {
      if (!driveService || !user || viewAsSuppressesBackgroundWrites()) return;
      const migrationKey = `${MIGRATION_KEY_PREFIX}_${user.uid}`;
      if (localStorage.getItem(migrationKey)) return;

      let didMigrate = false;
      let hasFailures = false;

      for (const docSnap of rawSnapDocs) {
        const raw = docSnap.data() as Record<string, unknown>;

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
          setCachedContent(docSnap.id, {
            students: withPins,
            ...emptyRosterFileExtras(),
          });
          const idx = metaListRef.current.findIndex((m) => m.id === docSnap.id);
          if (idx >= 0) {
            metaListRef.current[idx] = {
              ...metaListRef.current[idx],
              driveFileId,
              studentCount: withPins.length,
            };
          }
          const rosterName =
            typeof raw.name === 'string'
              ? raw.name
              : (metaListRef.current[idx]?.name ?? '');
          if (rosterName) {
            void syncRosterPinIndex(docSnap.id, rosterName, withPins);
          } else {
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
    [driveService, user, uploadRosterFileToDrive, setCachedContent]
  );

  const verifiedRefreshUid = user && !isAuthBypass ? user.uid : null;
  useEffect(() => {
    if (verifiedRefreshUid)
      void refreshVerifiedClassesIfStale(verifiedRefreshUid);
  }, [verifiedRefreshUid]);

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

      for (const meta of metaList) {
        const prevFileId = prevDriveFileIdRef.current.get(meta.id) ?? null;
        const prevSyncedAt = prevSyncedAtRef.current.get(meta.id);
        const savedElsewhere =
          meta.contentRev !== prevContentRevRef.current.get(meta.id) &&
          !(meta.contentRev && ownContentRevsRef.current.has(meta.contentRev));
        if (
          meta.driveFileId !== prevFileId ||
          meta.classlinkSyncedAt !== prevSyncedAt ||
          savedElsewhere
        ) {
          dropCachedContent(meta.id);
        }
        prevDriveFileIdRef.current.set(meta.id, meta.driveFileId);
        prevSyncedAtRef.current.set(meta.id, meta.classlinkSyncedAt);
        prevContentRevRef.current.set(meta.id, meta.contentRev);
      }

      const runAsync = async () => {
        try {
          await runMigrationIfNeeded(metaList, rawDocs);
          const full = await buildRosters(metaList);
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
  }, [user, buildRosters, runMigrationIfNeeded, dropCachedContent]);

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
      if (withPins.length > 0 && !driveService) {
        throw new Error('Google Drive is not connected');
      }
      const fileContent = pruneRosterFileContent({
        students: withPins,
        ...emptyRosterFileExtras(),
        ...extras,
      });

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

      if (driveService && withPins.length > 0) {
        const rosterRef = doc(db, 'users', user.uid, 'rosters', ref.id);
        let uploadedFileId: string | null = null;
        try {
          const driveFileId = await uploadRosterFileToDrive(
            ref.id,
            fileContent
          );
          uploadedFileId = driveFileId;
          await viewAsDirectSave(rosterRef, ['driveFileId'], () =>
            updateDoc(rosterRef, { driveFileId })
          );
          setCachedContent(ref.id, fileContent);
        } catch (err) {
          console.error('Failed to upload roster students to Drive:', err);
          if (uploadedFileId) {
            try {
              await driveService.deleteFile(uploadedFileId);
            } catch (cleanupErr) {
              console.error('Failed to delete Drive roster file:', cleanupErr);
            }
          }
          try {
            await viewAsDirectSave(rosterRef, null, () => deleteDoc(rosterRef));
          } catch (cleanupErr) {
            console.error('Failed to delete unsaved roster:', cleanupErr);
          }
          throw new Error('Failed to save the new class to Drive', {
            cause: err,
          });
        }
      }

      void syncRosterPinIndex(ref.id, name, withPins);

      return ref.id;
    },
    [user, driveService, uploadRosterFileToDrive, setCachedContent]
  );

  const updateRoster = useCallback(
    async (id: string, updates: Partial<ClassRoster>) => {
      if (!user) return;

      if (isAuthBypass) {
        mockRosterStore.updateRoster(id, updates);
        return;
      }

      const { students, groups, defaultOverridesByStudentId, ...metaUpdates } =
        updates;

      if (
        students !== undefined ||
        groups !== undefined ||
        defaultOverridesByStudentId !== undefined
      ) {
        const existingMeta = metaListRef.current.find((m) => m.id === id);
        let cachedContent = studentsCacheRef.current.get(id);

        if (cachedContent === undefined) {
          if (!existingMeta?.driveFileId) {
            cachedContent = { students: [], ...emptyRosterFileExtras() };
          } else if (!driveService) {
            throw new Error(
              `Cannot update roster ${id}: Drive is unavailable and its saved contents are not loaded`
            );
          } else {
            cachedContent = await loadRosterFileFromDrive(
              existingMeta.driveFileId
            );
            setCachedContent(id, cachedContent);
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
          ...(previousContent.lastSync
            ? { lastSync: previousContent.lastSync }
            : {}),
        });

        const contentChanged =
          stableStringify(nextContent) !==
          stableStringify(pruneRosterFileContent(previousContent));
        if (contentChanged && !driveService) {
          throw new Error('Google Drive is not connected');
        }

        setCachedContent(id, nextContent);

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
              contentRev: nextContentRev(),
            };
            await viewAsDirectSave(rosterRef, Object.keys(rosterUpdates), () =>
              updateDoc(rosterRef, rosterUpdates)
            );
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
            setCachedContent(id, previousContent);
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
        const rosterRef = doc(db, 'users', user.uid, 'rosters', id);
        await viewAsDirectSave(rosterRef, Object.keys(metaUpdates), () =>
          updateDoc(rosterRef, metaUpdates)
        );
      }
    },
    [
      user,
      driveService,
      uploadRosterFileToDrive,
      loadRosterFileFromDrive,
      setCachedContent,
      nextContentRev,
    ]
  );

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
      if (!driveService) {
        throw new Error(
          `Cannot save groups to roster ${rosterId}: Drive is unavailable`
        );
      }
      if (existingMeta?.driveFileId) {
        current = await loadRosterFileFromDrive(existingMeta.driveFileId);
      } else {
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

      setCachedContent(rosterId, nextContent);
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

      try {
        const driveFileId = await uploadRosterFileToDrive(
          rosterId,
          nextContent,
          existingMeta?.driveFileId
        );
        await updateDoc(doc(db, 'users', user.uid, 'rosters', rosterId), {
          ...(driveFileId !== existingMeta?.driveFileId ? { driveFileId } : {}),
          contentRev: nextContentRev(),
        });
      } catch (err) {
        console.error('Failed to append roster groups to Drive:', err);
        setCachedContent(rosterId, current);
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
    [
      user,
      driveService,
      uploadRosterFileToDrive,
      loadRosterFileFromDrive,
      setCachedContent,
      nextContentRev,
    ]
  );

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

      const previousAbsent = rostersRef.current.find(
        (r) => r.id === rosterId
      )?.absent;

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
      dropCachedContent(id);
      if (viewerRosterId === id) setViewerRoster(null);
    },
    [user, viewerRosterId, setViewerRoster, driveService, dropCachedContent]
  );

  const sharedSets = useTeacherSharedAccommodations(user?.uid ?? null);
  useCarryInRosterDefaults(user?.uid ?? null, sharedSets, rosters);
  const visibleRosters = useMemo(
    () =>
      sharedSets
        ? rosters.map((r) => withSharedAccommodations(r, sharedSets))
        : rosters,
    [rosters, sharedSets]
  );

  const fileOverridesFor = useCallback(
    (rosterId: string): Record<string, StudentOverride> | undefined =>
      rostersRef.current.find((r) => r.id === rosterId)
        ?.defaultOverridesByStudentId,
    []
  );

  return useMemo(
    () => ({
      rosters: visibleRosters,
      fileOverridesFor,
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
      fileOverridesFor,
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
