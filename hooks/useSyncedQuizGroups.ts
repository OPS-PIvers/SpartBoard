/**
 * useSyncedQuizGroups
 *
 * Real-time bridge between the synced-quiz canonical docs at
 * `/synced_quizzes/{groupId}` and the teacher's UI. Given a (possibly
 * changing) set of group ids the local user participates in, this hook
 * keeps an in-memory `Map<groupId, SyncedQuizGroup>` populated via
 * per-doc `onSnapshot` listeners and exposes a small action API for
 * publishing edits, pulling the canonical into a local replica, and
 * joining/leaving via the matching Cloud Functions.
 *
 * Why per-doc listeners (instead of a `where(documentId(), 'in', ...)`
 * query): the `in` operator caps at 30 ids and would still need to be
 * re-issued on every list change; per-doc listeners diff naturally as
 * ids come and go, and at the realistic teacher scale (a handful of
 * synced groups per teacher) the listener count is fine.
 *
 * The publish path runs inside a Firestore transaction that asserts the
 * pre-write `version` matches the caller's expected base version and
 * increments by exactly one. The Firestore rule on `synced_quizzes`
 * mirrors the +1 invariant as defense-in-depth, so a concurrent loser
 * will retry against the new base version rather than silently
 * overwriting a peer's edit.
 */

import { sessionDistrictStamp } from '@/utils/sessionDistrict';
import { useEffect, useState } from 'react';
import { DISTRICT_READ_ONLY_MESSAGE } from '@/utils/districtLibraryOrigin';
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import { logError } from '@/utils/logError';
import { normalizeQuizQuestions } from '@/utils/quizQuestionNormalize';
import { normalizeQuizTranslation } from '@/utils/quizTranslationNormalize';
import { syncedQuizContentFields } from '@/utils/syncedQuizContent';
import type { QuizDriveLike } from '@/utils/mockQuizDriveService';
import type {
  PaperSheetStimulus,
  PlcQuizVersionContent,
  QuizBankSlot,
  QuizBehaviorSettings,
  QuizOrderEntry,
  QuizQuestion,
  QuizSection,
  QuizStimulus,
  QuizTranslation,
  QuizTranslationIndexEntry,
  SyncedQuizGroup,
  SyncedQuizVersionSnapshot,
} from '@/types';

const SYNCED_QUIZZES_COLLECTION = 'synced_quizzes';
const VERSIONS_SUBCOLLECTION = 'versions';

/**
 * Bounded version-history cap (PRD §5.1 / §3.10, Decision 5.1). After each
 * publish writes a pre-edit snapshot, the client prunes the `versions`
 * subcollection down to the newest `VERSION_HISTORY_LIMIT`; a server-side GC
 * handles any further trimming. Kept identical for quizzes and video
 * activities so the two histories stay symmetric.
 */
export const VERSION_HISTORY_LIMIT = 10;

export interface PublishSyncedQuizInput {
  /** Title to publish to the canonical doc. */
  title: string;
  /** Question list to publish. */
  questions: QuizQuestion[];
  /** Stimuli referenced by the questions. Omitted = clear on the canonical. */
  stimuli?: QuizStimulus[];
  /** Paper answer-sheet stimuli. Omitted = clear on the canonical. */
  paperSheetStimuli?: PaperSheetStimulus[];
  /** Read-aloud language. Omitted = clear on the canonical. */
  language?: string;
  /** Bank slots, order and sections. Omitted = clear on the canonical. */
  bankSlots?: QuizBankSlot[];
  order?: QuizOrderEntry[];
  sections?: QuizSection[];
  /**
   * The version of the canonical doc the caller's local Drive replica is
   * based on. The transaction asserts `current.version === expectedVersion`;
   * a mismatch throws so the caller can prompt the user to pull the latest
   * from a peer before re-applying their edit.
   */
  expectedVersion: number;
  /** Auth uid of the publishing teacher. Stamped into `updatedBy`. */
  uid: string;
  /** Behavior settings to publish alongside content (optional). */
  behavior?: QuizBehaviorSettings;
  /**
   * Whole translation sidecars by locale. Omitted = preserve whatever the
   * canonical already carries; an explicit empty map clears it.
   */
  translations?: Record<string, QuizTranslation>;
}

export interface PublishSyncedQuizResult {
  /** New version of the canonical doc after the increment. */
  version: number;
}

/** The caller is no longer in the synced group's participants, so their copy should stop syncing. */
export class SyncedGroupNotParticipantError extends Error {
  constructor() {
    super('You are not a participant of this synced group.');
    this.name = 'SyncedGroupNotParticipantError';
  }
}

export class SyncedQuizVersionConflictError extends Error {
  readonly currentVersion: number;
  readonly expectedVersion: number;
  constructor(expectedVersion: number, currentVersion: number) {
    super(
      `Synced quiz canonical version is ${currentVersion} but caller expected ${expectedVersion}.`
    );
    this.name = 'SyncedQuizVersionConflictError';
    this.expectedVersion = expectedVersion;
    this.currentVersion = currentVersion;
  }
}

/**
 * Live-subscribe to a set of synced-group docs and keep their content
 * available as a `Map<groupId, SyncedQuizGroup>`. Pass `[]` (or
 * `undefined`) when the local user has no synced quizzes — listeners are
 * torn down and the map clears.
 */
export function useSyncedQuizGroupsByIds(
  syncGroupIds: readonly string[] | undefined
): {
  groups: Map<string, SyncedQuizGroup>;
  loading: boolean;
} {
  const [groups, setGroups] = useState<Map<string, SyncedQuizGroup>>(
    () => new Map()
  );
  const [loading, setLoading] = useState<boolean>(
    () => (syncGroupIds?.length ?? 0) > 0
  );

  // Stable identity for the id list so the effect only re-runs when the
  // SET of ids changes, not when the parent re-renders with the same
  // contents in a fresh array reference. Inside the effect we re-derive
  // the id list from `idsKey` rather than closing over the prop so the
  // effect's dependency list reflects what it actually consumes.
  // Dedupe first — a repeated id would otherwise inflate `total` below and hang `loading` at `true` forever.
  const idsKey = Array.from(new Set(syncGroupIds ?? []))
    .sort()
    .join(',');

  // Adjust state during render when the id set changes — React's
  // sanctioned alternative to calling setState synchronously inside an
  // effect body. On every transition we prune the map down to entries
  // whose ids are still in scope so a teacher who detaches from a
  // synced group doesn't keep seeing the stale entry drive UI badges
  // long after the listener was torn down. Empty → clear and exit
  // loading. Non-empty → keep matching entries, re-enter loading until
  // each new id's listener resolves.
  const [prevIdsKey, setPrevIdsKey] = useState(idsKey);
  if (prevIdsKey !== idsKey) {
    setPrevIdsKey(idsKey);
    if (idsKey === '') {
      setGroups((prev) => (prev.size === 0 ? prev : new Map()));
      setLoading(false);
    } else {
      const liveIds = new Set(idsKey.split(','));
      setGroups((prev) => {
        let mutated = false;
        const next = new Map<string, SyncedQuizGroup>();
        for (const [groupId, group] of prev) {
          if (liveIds.has(groupId)) {
            next.set(groupId, group);
          } else {
            mutated = true;
          }
        }
        if (!mutated && next.size === prev.size) return prev;
        return next;
      });
      setLoading(true);
    }
  }

  useEffect(() => {
    if (idsKey === '') return;
    const ids = idsKey.split(',');
    // Track which group ids have resolved at least one snapshot in a
    // Set rather than a decrementing counter. Firestore can deliver a
    // cached snapshot followed by a server snapshot for the same doc
    // in quick succession; a counter would decrement twice and exit
    // loading prematurely (or even underflow). The Set is naturally
    // idempotent on a doubled callback.
    const resolved = new Set<string>();
    const total = ids.length;
    const markResolved = (groupId: string) => {
      if (resolved.has(groupId)) return;
      resolved.add(groupId);
      if (resolved.size === total) setLoading(false);
    };
    const unsubs: Array<() => void> = ids.map((groupId) =>
      onSnapshot(
        doc(db, SYNCED_QUIZZES_COLLECTION, groupId),
        (snap) => {
          setGroups((prev) => {
            const next = new Map(prev);
            if (snap.exists()) {
              next.set(groupId, {
                id: groupId,
                ...(snap.data() as Omit<SyncedQuizGroup, 'id'>),
              });
            } else {
              next.delete(groupId);
            }
            return next;
          });
          markResolved(groupId);
        },
        (err) => {
          logError('useSyncedQuizGroups.subscribe', err, { groupId });
          markResolved(groupId);
        }
      )
    );
    return () => {
      unsubs.forEach((u) => u());
    };
  }, [idsKey]);

  return { groups, loading };
}

/**
 * Conservative ceiling for the whole synced group doc. Firestore's hard cap is
 * 1 MiB; stop well short of it so questions and stimuli always have room.
 */
const MAX_SYNCED_DOC_BYTES = 800_000;

/** UTF-8 byte length of a value's JSON form — Firestore bills bytes, not UTF-16 units. */
function jsonByteLength(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value) ?? '').length;
}

export interface SyncedTranslationsLoad {
  /** The locales that loaded and fit inside the byte budget. */
  translations: Record<string, QuizTranslation>;
  /** False when any indexed locale failed to load or was dropped for size. */
  complete: boolean;
}

/**
 * Load the owner's translation sidecars for the group doc. A locale whose
 * sidecar fails to load, or that would push the doc past the byte ceiling, is
 * omitted and logged — syncing content must never fail over a translation. Pass
 * the rest of the doc as `docBase` so the budget accounts for it.
 */
export async function loadTranslationsForSync(
  drive: Pick<QuizDriveLike, 'loadTranslation'>,
  index: Record<string, QuizTranslationIndexEntry> | undefined,
  context: {
    quizId?: string;
    groupId?: string;
    docBase?: Record<string, unknown>;
  } = {}
): Promise<SyncedTranslationsLoad> {
  const { docBase, ...logContext } = context;
  const entries = Object.entries(index ?? {});
  if (entries.length === 0) return { translations: {}, complete: true };
  const out: Record<string, QuizTranslation> = {};
  let bytes = docBase ? jsonByteLength(docBase) : 0;
  let complete = true;
  for (const [locale, entry] of entries) {
    try {
      const payload = await drive.loadTranslation(entry.driveFileId);
      const size = jsonByteLength(payload);
      if (bytes + size > MAX_SYNCED_DOC_BYTES) {
        complete = false;
        logError(
          'useSyncedQuizGroups.loadTranslationsForSync.tooLarge',
          new Error('Translation payload exceeds the synced-doc byte ceiling'),
          { ...logContext, locale }
        );
        continue;
      }
      bytes += size;
      out[locale] = payload;
    } catch (err) {
      complete = false;
      logError('useSyncedQuizGroups.loadTranslationsForSync', err, {
        ...logContext,
        locale,
      });
    }
  }
  return { translations: out, complete };
}

/**
 * Turn a load result into the publish/create input fragment. Publishing is a
 * whole-map replace, so only a complete load may be written: a partial one
 * would drop the locales that failed this round. Anything short of complete
 * omits the key and preserves whatever the canonical already carries.
 */
export function syncedTranslationsInput(load: SyncedTranslationsLoad): {
  translations?: Record<string, QuizTranslation>;
} {
  return load.complete ? { translations: load.translations } : {};
}

/**
 * Trust boundary for the group doc's translations map: peers write it, and the
 * rule only checks that it is a map. Drop non-object locale payloads and coerce
 * the rest before anything downstream reads them.
 */
function normalizeSyncedTranslations(
  raw: unknown
): Record<string, QuizTranslation> | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const out: Record<string, QuizTranslation> = {};
  for (const [locale, payload] of Object.entries(
    raw as Record<string, unknown>
  )) {
    if (
      typeof payload !== 'object' ||
      payload === null ||
      Array.isArray(payload)
    ) {
      continue;
    }
    out[locale] = normalizeQuizTranslation(payload);
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Read the latest canonical content for a single synced group. Used by
 * the "Sync available" pull path on quiz library cards (writes the
 * returned content into the caller's Drive replica, then bumps the local
 * `lastSyncedVersion`).
 */
export async function pullSyncedQuizContent(groupId: string): Promise<{
  title: string;
  questions: QuizQuestion[];
  stimuli?: QuizStimulus[];
  paperSheetStimuli?: PaperSheetStimulus[];
  language?: string;
  bankSlots?: QuizBankSlot[];
  order?: QuizOrderEntry[];
  sections?: QuizSection[];
  behavior?: QuizBehaviorSettings;
  translations?: Record<string, QuizTranslation>;
  version: number;
}> {
  const snap = await getDoc(doc(db, SYNCED_QUIZZES_COLLECTION, groupId));
  if (!snap.exists()) {
    throw new Error('Synced quiz group not found.');
  }
  const data = snap.data() as Pick<
    SyncedQuizGroup,
    | 'title'
    | 'questions'
    | 'stimuli'
    | 'paperSheetStimuli'
    | 'language'
    | 'bankSlots'
    | 'order'
    | 'sections'
    | 'behavior'
    | 'translations'
    | 'version'
  >;
  const translations = normalizeSyncedTranslations(data.translations);
  return {
    title: data.title,
    questions: normalizeQuizQuestions(data.questions ?? []),
    stimuli: data.stimuli,
    paperSheetStimuli: data.paperSheetStimuli,
    language: data.language,
    ...(data.bankSlots?.length ? { bankSlots: data.bankSlots } : {}),
    ...(data.order?.length ? { order: data.order } : {}),
    ...(data.sections?.length ? { sections: data.sections } : {}),
    behavior: data.behavior,
    ...(translations ? { translations } : {}),
    version: data.version ?? 1,
  };
}

/** True when `uid` is a current participant of the synced quiz group (a share may only invite to such a group). */
export async function isSyncedQuizGroupParticipant(
  groupId: string,
  uid: string
): Promise<boolean> {
  // A teacher outside the group, its PLC and staff can't read it; treat that as not offerable.
  const snap = await getDoc(doc(db, SYNCED_QUIZZES_COLLECTION, groupId)).catch(
    (err: unknown) => {
      if ((err as { code?: string }).code === 'permission-denied') return null;
      throw err;
    }
  );
  const participants = snap?.exists()
    ? (snap.data() as SyncedQuizGroup).participants
    : undefined;
  return (
    !!participants && Object.prototype.hasOwnProperty.call(participants, uid)
  );
}

/**
 * Create the canonical doc for a brand-new synced group. Used by
 * `shareAssignment` when the source quiz has no `syncGroupId` yet — the
 * sharer is the sole initial participant.
 *
 * Returns the assigned `groupId`. The doc is written via `setDoc` (not
 * `addDoc`) so the rule's `request.resource.data.id == groupId`
 * invariant can be enforced.
 */
export async function createSyncedQuizGroup(input: {
  groupId: string;
  uid: string;
  title: string;
  questions: QuizQuestion[];
  stimuli?: QuizStimulus[];
  paperSheetStimuli?: PaperSheetStimulus[];
  language?: string;
  bankSlots?: QuizBankSlot[];
  order?: QuizOrderEntry[];
  sections?: QuizSection[];
  plcId?: string;
  behavior?: QuizBehaviorSettings;
  translations?: Record<string, QuizTranslation>;
}): Promise<void> {
  const now = Date.now();
  const payload: SyncedQuizGroup = {
    id: input.groupId,
    version: 1,
    title: input.title,
    questions: input.questions,
    ...syncedQuizContentFields(input),
    participants: { [input.uid]: { joinedAt: now } },
    ...(input.plcId ? { plcId: input.plcId } : {}),
    ...(input.behavior ? { behavior: input.behavior } : {}),
    ...(input.translations && Object.keys(input.translations).length > 0
      ? { translations: input.translations }
      : {}),
    createdAt: now,
    updatedAt: now,
    updatedBy: input.uid,
  };
  await setDoc(doc(db, SYNCED_QUIZZES_COLLECTION, input.groupId), {
    ...payload,
    ...(await sessionDistrictStamp()),
  });
}

/**
 * Transactionally publish a content edit to a synced group. Asserts the
 * caller's `expectedVersion` is still the canonical doc's `version`,
 * increments by 1, and stamps `updatedBy`.
 *
 * Throws `SyncedQuizVersionConflictError` if the caller's local replica
 * is behind a peer's published edit — the editor catches this and
 * prompts the teacher to pull the latest before re-applying their work.
 */
export async function publishSyncedQuiz(
  groupId: string,
  input: PublishSyncedQuizInput
): Promise<PublishSyncedQuizResult> {
  const ref = doc(db, SYNCED_QUIZZES_COLLECTION, groupId);
  const result = await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) {
      throw new Error('Synced quiz group not found.');
    }
    const current = snap.data() as SyncedQuizGroup;
    // District library canonicals change only through a package upload, admins included.
    if (current.districtItemId) throw new Error(DISTRICT_READ_ONLY_MESSAGE);
    // Checked before the version: a teacher removed from the group (e.g. after leaving the PLC) saves standalone.
    if (
      !current.participants ||
      !Object.prototype.hasOwnProperty.call(current.participants, input.uid)
    ) {
      throw new SyncedGroupNotParticipantError();
    }
    if (current.version !== input.expectedVersion) {
      throw new SyncedQuizVersionConflictError(
        input.expectedVersion,
        current.version
      );
    }
    const nextVersion = current.version + 1;
    const now = Date.now();
    // Note: we deliberately DO NOT touch `participants` from this client
    // path. The Firestore rule on /synced_quizzes/{groupId} requires
    // `request.resource.data.participants == resource.data.participants`
    // on update so the rule can keep the membership write-gate simple
    // (Cloud Functions are the only writer for `participants`). Any
    // per-user attribution would need to land via a server function.
    tx.update(ref, {
      version: nextVersion,
      title: input.title,
      questions: input.questions,
      // deleteField clears the canonical entry when the publisher removed
      // the quiz's last stimulus — leaving a stale array would resurrect
      // deleted stimuli on every peer pull.
      stimuli:
        input.stimuli && input.stimuli.length > 0
          ? input.stimuli
          : deleteField(),
      paperSheetStimuli:
        input.paperSheetStimuli && input.paperSheetStimuli.length > 0
          ? input.paperSheetStimuli
          : deleteField(),
      language: input.language ?? deleteField(),
      bankSlots: input.bankSlots?.length ? input.bankSlots : deleteField(),
      order: input.order?.length ? input.order : deleteField(),
      sections: input.sections?.length ? input.sections : deleteField(),
      // Preserve-on-omit like `behavior`: a caller that never loaded the
      // sidecars must not wipe the whole PLC's locales. An explicit empty map
      // is the only way to clear.
      ...(input.translations === undefined
        ? {}
        : {
            translations:
              Object.keys(input.translations).length > 0
                ? input.translations
                : deleteField(),
          }),
      updatedAt: now,
      updatedBy: input.uid,
      ...(input.behavior ? { behavior: input.behavior } : {}),
    });
    // Capture the PRE-edit content so the post-commit snapshot writer can
    // archive the version this publish is about to overwrite.
    return {
      version: nextVersion,
      preEditContent: buildQuizVersionContent(current),
      preEditVersion: current.version,
    };
  });

  // Fire-and-forget the version snapshot AFTER the canonical commit so
  // versioning never blocks (or fails) the publish. A snapshot/prune error
  // is logged but swallowed — the canonical write already succeeded.
  void writeQuizVersionSnapshot(groupId, {
    version: result.preEditVersion,
    content: result.preEditContent,
    savedBy: input.uid,
    savedAt: Date.now(),
  });

  return { version: result.version };
}

/**
 * Normalize a canonical quiz doc into the snapshot `content` payload — drops
 * the `behavior` key entirely when absent so we never persist `undefined`
 * (Firestore rejects it) and the schema-locked rule stays satisfied.
 */
function buildQuizVersionContent(
  source: Pick<
    SyncedQuizGroup,
    | 'title'
    | 'questions'
    | 'stimuli'
    | 'paperSheetStimuli'
    | 'language'
    | 'bankSlots'
    | 'order'
    | 'sections'
    | 'behavior'
  >
): PlcQuizVersionContent {
  return {
    title: source.title,
    questions: source.questions ?? [],
    ...syncedQuizContentFields(source),
    ...(source.behavior ? { behavior: source.behavior } : {}),
  };
}

/**
 * Write one snapshot to `versions/{version}` and prune the subcollection to
 * the newest `VERSION_HISTORY_LIMIT`. Keyed by canonical version so a retried
 * publish is idempotent (same version overwrites rather than duplicating).
 * Best-effort: callers invoke this fire-and-forget after the canonical commit.
 */
async function writeQuizVersionSnapshot(
  groupId: string,
  snapshot: SyncedQuizVersionSnapshot
): Promise<void> {
  try {
    await setDoc(
      doc(
        db,
        SYNCED_QUIZZES_COLLECTION,
        groupId,
        VERSIONS_SUBCOLLECTION,
        String(snapshot.version)
      ),
      snapshot
    );
    await pruneQuizVersions(groupId);
  } catch (err) {
    logError('useSyncedQuizGroups.writeVersionSnapshot', err, { groupId });
  }
}

/**
 * Delete any snapshots beyond the newest `VERSION_HISTORY_LIMIT`. Reads the
 * full (bounded) versions collection ordered oldest-first and batch-deletes
 * the overflow head.
 */
async function pruneQuizVersions(groupId: string): Promise<void> {
  const versionsRef = collection(
    db,
    SYNCED_QUIZZES_COLLECTION,
    groupId,
    VERSIONS_SUBCOLLECTION
  );
  const snap = await getDocs(query(versionsRef, orderBy('version', 'asc')));
  const overflow = snap.docs.length - VERSION_HISTORY_LIMIT;
  if (overflow <= 0) return;
  await Promise.all(snap.docs.slice(0, overflow).map((d) => deleteDoc(d.ref)));
}

/**
 * List the bounded version history for a synced quiz group, newest-first.
 * Used by the "Restore version" UI to surface the recoverable snapshots.
 */
export async function listSyncedVersions(
  groupId: string
): Promise<SyncedQuizVersionSnapshot[]> {
  const versionsRef = collection(
    db,
    SYNCED_QUIZZES_COLLECTION,
    groupId,
    VERSIONS_SUBCOLLECTION
  );
  const snap = await getDocs(query(versionsRef, orderBy('version', 'desc')));
  return snap.docs.map((d) => d.data() as SyncedQuizVersionSnapshot);
}

/**
 * Restore a snapshot's content back to the canonical doc. Re-publishes the
 * archived `content` through the normal version-precondition publish path so
 * the restore bumps `version` (and itself snapshots the pre-restore content),
 * reusing `SyncedQuizVersionConflictError` on a concurrent edit. Reads the
 * current canonical version first so the caller doesn't have to track it.
 */
export async function restoreSyncedVersion(
  groupId: string,
  version: number,
  uid: string
): Promise<PublishSyncedQuizResult> {
  const versionSnap = await getDoc(
    doc(
      db,
      SYNCED_QUIZZES_COLLECTION,
      groupId,
      VERSIONS_SUBCOLLECTION,
      String(version)
    )
  );
  if (!versionSnap.exists()) {
    throw new Error('Synced quiz version snapshot not found.');
  }
  const { content } = versionSnap.data() as SyncedQuizVersionSnapshot;
  const groupSnap = await getDoc(doc(db, SYNCED_QUIZZES_COLLECTION, groupId));
  if (!groupSnap.exists()) {
    throw new Error('Synced quiz group not found.');
  }
  const current = groupSnap.data() as SyncedQuizGroup;
  if (current.districtItemId) throw new Error(DISTRICT_READ_ONLY_MESSAGE);
  // Prefer the snapshot's stimuli; legacy snapshots (no field) keep the
  // current canonical's so a restore never silently wipes attachments.
  // Dangling pointers are sanitized on the next editor load/save.
  const restoredStimuli = content.stimuli ?? current.stimuli;
  const restoredSheetStimuli =
    content.paperSheetStimuli ?? current.paperSheetStimuli;
  // Snapshots predate translations, so a restore preserves the canonical's.
  const restoredTranslations = current.translations;
  // Older snapshots carry no bank slots; keep the canonical's draws.
  const restoredBankSlots = content.bankSlots ?? current.bankSlots;
  return publishSyncedQuiz(groupId, {
    title: content.title,
    questions: normalizeQuizQuestions(content.questions),
    expectedVersion: current.version,
    uid,
    ...(restoredStimuli && restoredStimuli.length > 0
      ? { stimuli: restoredStimuli }
      : {}),
    ...(restoredSheetStimuli && restoredSheetStimuli.length > 0
      ? { paperSheetStimuli: restoredSheetStimuli }
      : {}),
    ...(content.language ? { language: content.language } : {}),
    ...(restoredBankSlots?.length ? { bankSlots: restoredBankSlots } : {}),
    ...(content.order?.length ? { order: content.order } : {}),
    ...(content.sections?.length ? { sections: content.sections } : {}),
    ...(content.behavior ? { behavior: content.behavior } : {}),
    ...(restoredTranslations ? { translations: restoredTranslations } : {}),
  });
}

// ---------------------------------------------------------------------------
// Cloud Function callables — thin shims so call-sites can stay on the
// hook's import surface rather than importing Firebase Functions directly.
// ---------------------------------------------------------------------------

interface JoinResponse {
  groupId: string;
  version: number;
  alreadyJoined: boolean;
}
interface LeaveResponse {
  remainingParticipants: number;
}

/** Discriminator for the PLC clean-detach callable (see detachPlcSyncLinkage). */
export type PlcSyncLinkageKind = 'quiz' | 'video-activity';

interface DetachPlcSyncLinkageResponse {
  groupId: string;
  remainingParticipants: number;
  alreadyDetached: boolean;
}

/**
 * Adds the caller to the synced group referenced by the given share id.
 * The Cloud Function looks up `/shared_assignments/{shareId}.syncGroupId`
 * and writes membership via the Admin SDK so client-side rules don't
 * need to allow `participants` mutations.
 */
export async function callJoinSyncedQuizGroup(
  shareId: string
): Promise<JoinResponse> {
  const fn = httpsCallable<{ shareId: string }, JoinResponse>(
    functions,
    'joinSyncedQuizGroup'
  );
  const result = await fn({ shareId });
  return result.data;
}

/**
 * Removes the caller from the synced group. Empty groups are intentionally
 * preserved — see syncedQuizGroups.ts for rationale.
 */
export async function callLeaveSyncedQuizGroup(
  groupId: string
): Promise<LeaveResponse> {
  const fn = httpsCallable<{ groupId: string }, LeaveResponse>(
    functions,
    'leaveSyncedQuizGroup'
  );
  const result = await fn({ groupId });
  return result.data;
}

/**
 * PLC variant of `callJoinSyncedQuizGroup` (Phase 2). Adds the caller to
 * the synced group referenced by `plcs/{plcId}/quizzes/{plcQuizId}` after
 * the Cloud Function verifies the caller is a current PLC member. Used by
 * the PLC Quiz Library tab's "Add to my library (Sync)" path.
 */
export async function callJoinPlcQuizSyncGroup(
  plcId: string,
  plcQuizId: string
): Promise<JoinResponse> {
  const fn = httpsCallable<{ plcId: string; plcQuizId: string }, JoinResponse>(
    functions,
    'joinPlcQuizSyncGroup'
  );
  const result = await fn({ plcId, plcQuizId });
  return result.data;
}

/**
 * Phase 3 sibling of `callJoinPlcQuizSyncGroup`. Resolves `syncGroupId`
 * via `plcs/{plcId}/assignments/{plcAssignmentId}` instead of the
 * `quizzes/` subcollection. Used by the PLC Assignments tab's "Add to my
 * board (Sync)" path. The Cloud Function performs the same Admin-SDK
 * membership check before joining the caller to the canonical synced
 * group.
 */
export async function callJoinPlcAssignmentSyncGroup(
  plcId: string,
  plcAssignmentId: string
): Promise<JoinResponse> {
  const fn = httpsCallable<
    { plcId: string; plcAssignmentId: string },
    JoinResponse
  >(functions, 'joinPlcAssignmentSyncGroup');
  const result = await fn({ plcId, plcAssignmentId });
  return result.data;
}

/**
 * Wave 4 (PRD §5.3, Decision 5.3) — clean-detach a PLC synced linkage.
 *
 * The inverse of `callJoinPlcQuizSyncGroup` /
 * `callJoinPlcVideoActivitySyncGroup`. Given a PLC content header
 * (`plcs/{plcId}/quizzes/{id}` or `plcs/{plcId}/video_activities/{id}`),
 * the Cloud Function verifies the caller is a current PLC member, resolves
 * the header's `syncGroupId`, and removes the caller's uid from the
 * canonical `synced_*` `participants` map via the Admin SDK.
 *
 * Why a callable and not a client write? Firestore rules forbid clients
 * from mutating a synced group's `participants` map — detach MUST be a
 * server op. This is the canonical fix for the "orphanedGroup" gap where
 * unshare tombstoned the PLC header but left the teacher as a phantom
 * participant on the canonical doc.
 *
 * Idempotent (`alreadyDetached: true` when the caller was already absent);
 * empty groups are intentionally preserved for re-share (gcPlcOrphans
 * reaps them).
 */
export async function callDetachPlcSyncLinkage(
  plcId: string,
  kind: PlcSyncLinkageKind,
  plcContentId: string
): Promise<DetachPlcSyncLinkageResponse> {
  const fn = httpsCallable<
    { plcId: string; kind: PlcSyncLinkageKind; plcContentId: string },
    DetachPlcSyncLinkageResponse
  >(functions, 'detachPlcSyncLinkage');
  const result = await fn({ plcId, kind, plcContentId });
  return result.data;
}
