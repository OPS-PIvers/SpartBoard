import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import type {
  GuidedLearningBuildingSetIndex,
  GuidedLearningSet,
  GuidedLearningSetMetadata,
  WidgetType,
} from '@/types';
import {
  UNFILED_CATEGORY_ID,
  helpAudienceOf,
  isUnfiled,
  type HelpAudience,
  type HelpPublishRefusal,
  type HelpResourceItem,
} from '@/types/helpCenter';
import {
  loadBuildingSet,
  saveBuildingSetDoc,
  setHelpCenterFlag,
} from '@/hooks/useGuidedLearning';
import {
  clearStudentTourMarker,
  publishTour,
} from '@/components/tours/publishedTours';
import { tourStepsOf } from '@/components/tours/tourSession';
import { anchorProblem } from '@/components/tours/tourHealth';
import { tourStepStatus } from '@/components/tours/editor/stepStatus';
import {
  isLiveTourSet,
  isWebTourSet,
} from '@/components/widgets/GuidedLearning/utils/liveTour';
import { openAssignmentIdsForSet } from '@/utils/guidedLearningFileRelease';

export const HELP_ITEMS_COLLECTION = 'help_resources';
const PERSONAL_GL_COLLECTION = 'guided_learning';
const UNTITLED = 'Untitled guide';

export interface HelpAuthor {
  uid: string;
  email: string | null;
  orgId: string | null;
  isSuperAdmin: boolean;
}

export function helpScopeFor(author: HelpAuthor): string | null {
  if (author.isSuperAdmin) return null;
  if (!author.orgId)
    throw new Error('You need an organization to add Help Center items.');
  return author.orgId;
}

export const helpCopyIdFor = (personalSetId: string): string =>
  `help-${personalSetId}`;

type ItemSource = Pick<GuidedLearningSet, 'id' | 'title'> & {
  description?: string | null;
};

export function buildHiddenHelpItem(
  set: ItemSource,
  author: HelpAuthor,
  id: string,
  opts: {
    order?: number;
    widgetTypes?: WidgetType[];
    now?: number;
    audience?: HelpAudience;
  } = {}
): HelpResourceItem {
  const now = opts.now ?? Date.now();
  return {
    id,
    kind: 'guided-learning',
    title: (set.title.trim() || UNTITLED).slice(0, 200),
    description: (set.description ?? '').trim().slice(0, 1000),
    categoryId: UNFILED_CATEGORY_ID,
    order: opts.order ?? 0,
    visible: false,
    orgId: helpScopeFor(author),
    widgetTypes: opts.widgetTypes ?? [],
    url: null,
    embedType: null,
    setId: set.id,
    openCount: 0,
    createdBy: author.uid,
    createdByEmail: author.email ?? '',
    createdAt: now,
    updatedAt: now,
    ...(opts.audience &&
      opts.audience !== 'teachers' && { audience: opts.audience }),
  };
}

export async function createHiddenHelpItem(
  set: ItemSource,
  author: HelpAuthor,
  opts: {
    order?: number;
    widgetTypes?: WidgetType[];
    audience?: HelpAudience;
  } = {}
): Promise<HelpResourceItem> {
  const ref = doc(collection(db, HELP_ITEMS_COLLECTION));
  const item = buildHiddenHelpItem(set, author, ref.id, opts);
  await setDoc(ref, item);
  return item;
}

export type MoveSource =
  | {
      kind: 'building';
      set: Pick<GuidedLearningBuildingSetIndex, 'id' | 'title'> & {
        description?: string | null;
      };
    }
  | {
      kind: 'personal';
      set: Pick<
        GuidedLearningSetMetadata,
        'id' | 'title' | 'driveFileId' | 'updatedAt'
      >;
    };

export interface MoveDeps {
  loadSetData: (driveFileId: string) => Promise<GuidedLearningSet>;
  deleteSet: (setId: string, driveFileId: string) => Promise<void>;
  existingItems?: readonly HelpResourceItem[];
}

export type MoveOutcome = 'flagged' | 'removed' | 'tagged' | 'kept';

export interface MoveResult {
  item: HelpResourceItem;
  setId: string;
  original: MoveOutcome;
}

export async function findHelpItemsForSet(
  setId: string,
  author: HelpAuthor
): Promise<HelpResourceItem[]> {
  const scope = helpScopeFor(author);
  const filters = [where('setId', '==', setId)];
  if (!author.isSuperAdmin) filters.push(where('orgId', '==', scope));
  const snap = await getDocs(
    query(collection(db, HELP_ITEMS_COLLECTION), ...filters)
  );
  return snap.docs.map((d) => d.data() as HelpResourceItem);
}

const itemFor = async (
  set: ItemSource,
  author: HelpAuthor,
  existing: readonly HelpResourceItem[] | undefined
): Promise<{ item: HelpResourceItem; created: boolean }> => {
  const known = existing ?? (await findHelpItemsForSet(set.id, author));
  const found = known.find(
    (item) => item.kind === 'guided-learning' && item.setId === set.id
  );
  if (found) return { item: found, created: false };
  return { item: await createHiddenHelpItem(set, author), created: true };
};

export async function moveSetToHelpCenter(
  source: MoveSource,
  author: HelpAuthor,
  deps: MoveDeps
): Promise<MoveResult> {
  helpScopeFor(author);
  if (source.kind === 'building') {
    const { item, created } = await itemFor(
      source.set,
      author,
      deps.existingItems
    );
    await setHelpCenterFlag(source.set.id, true).catch(async (err: unknown) => {
      if (created)
        await deleteDoc(doc(db, HELP_ITEMS_COLLECTION, item.id)).catch(
          () => undefined
        );
      throw err;
    });
    return { item, setId: source.set.id, original: 'flagged' };
  }

  const personal = source.set;
  const copyId = helpCopyIdFor(personal.id);
  let copy = await loadBuildingSet(copyId);
  const replaceable = !copy || personal.updatedAt <= copy.createdAt;
  if (!copy) {
    const loaded = await deps.loadSetData(personal.driveFileId);
    const now = Date.now();
    copy = {
      ...loaded,
      id: copyId,
      isBuilding: true,
      helpCenter: true,
      authorUid: author.uid,
      createdAt: now,
      updatedAt: now,
    };
    await saveBuildingSetDoc(copy);
  } else if (!copy.helpCenter) {
    await setHelpCenterFlag(copyId, true);
  }
  const { item } = await itemFor(copy, author, deps.existingItems);
  if (!replaceable) return { item, setId: copyId, original: 'kept' };

  const open = await openAssignmentIdsForSet(author.uid, personal.id);
  if (open.length > 0) {
    await markMovedToHelpCenter(author.uid, personal.id);
    return { item, setId: copyId, original: 'tagged' };
  }
  await deps.deleteSet(personal.id, personal.driveFileId);
  return { item, setId: copyId, original: 'removed' };
}

const markMovedToHelpCenter = (uid: string, setId: string): Promise<void> =>
  updateDoc(doc(db, 'users', uid, PERSONAL_GL_COLLECTION, setId), {
    movedToHelpCenterAt: Date.now(),
  });

export const isPendingHelpCenterMove = (
  meta: Pick<GuidedLearningSetMetadata, 'movedToHelpCenterAt' | 'updatedAt'>
): boolean =>
  typeof meta.movedToHelpCenterAt === 'number' &&
  meta.updatedAt <= meta.movedToHelpCenterAt;

export async function finishPendingMove(
  uid: string,
  meta: Pick<
    GuidedLearningSetMetadata,
    'id' | 'driveFileId' | 'movedToHelpCenterAt' | 'updatedAt'
  >,
  deleteSet: MoveDeps['deleteSet']
): Promise<'removed' | 'waiting' | 'none'> {
  if (!isPendingHelpCenterMove(meta)) return 'none';
  const open = await openAssignmentIdsForSet(uid, meta.id);
  if (open.length > 0) return 'waiting';
  await deleteSet(meta.id, meta.driveFileId);
  return 'removed';
}

export function publishRefusalOf(
  item: Pick<HelpResourceItem, 'kind' | 'categoryId' | 'setId'>,
  set: GuidedLearningSet | null
): HelpPublishRefusal | null {
  if (isUnfiled(item)) return 'unfiled';
  if (item.kind !== 'guided-learning') return 'missing-set';
  if (!item.setId || !set) return 'missing-set';
  if (isWebTourSet(set)) return 'web-tour';
  if (!isLiveTourSet(set)) return set.steps.length > 0 ? null : 'no-steps';
  const steps = tourStepsOf(set);
  if (steps.length === 0) return 'no-steps';
  const statuses = steps.map((step) => tourStepStatus(step, []));
  const failing = steps.some((step, i) => {
    const status = statuses[i];
    if (status === 'unregistered' || status === 'missing') return true;
    return status === 'ok' && !!step.tour.anchor
      ? anchorProblem(step.tour.anchor) !== null
      : false;
  });
  if (failing) return 'failing-steps';
  if (statuses.includes('unbound')) return 'unchecked-steps';
  return null;
}

export type PublishResult =
  { ok: true } | { ok: false; reason: HelpPublishRefusal };

export async function publishHelpItem(
  item: HelpResourceItem,
  uid: string
): Promise<PublishResult> {
  const set =
    item.kind === 'guided-learning' && item.setId
      ? await loadBuildingSet(item.setId)
      : null;
  const reason = publishRefusalOf(item, set);
  if (reason) return { ok: false, reason };
  if (set && isLiveTourSet(set))
    await publishTour(set, uid, helpAudienceOf(item));
  await updateDoc(doc(db, HELP_ITEMS_COLLECTION, item.id), {
    visible: true,
    updatedAt: Date.now(),
  });
  return { ok: true };
}

export async function hideHelpItem(
  item: Pick<HelpResourceItem, 'id'> &
    Partial<Pick<HelpResourceItem, 'audience' | 'setId'>>
): Promise<void> {
  await updateDoc(doc(db, HELP_ITEMS_COLLECTION, item.id), {
    visible: false,
    updatedAt: Date.now(),
  });
  if (item.audience === 'students' && item.setId)
    await clearStudentTourMarker(item.setId);
}

export async function copyHelpItemToLibrary(
  item: Pick<HelpResourceItem, 'kind' | 'setId'>,
  uid: string,
  saveSet: (set: GuidedLearningSet) => Promise<unknown>
): Promise<GuidedLearningSet> {
  if (item.kind !== 'guided-learning' || !item.setId)
    throw new Error('Only a Picture guide can be copied to your library.');
  const source = await loadBuildingSet(item.setId);
  if (!source) throw new Error('This guide was deleted.');
  if (isLiveTourSet(source) || isWebTourSet(source))
    throw new Error('Only a Picture guide can be copied to your library.');
  const now = Date.now();
  const { isBuilding: _isBuilding, helpCenter: _helpCenter, ...rest } = source;
  const copy: GuidedLearningSet = {
    ...rest,
    id: crypto.randomUUID(),
    authorUid: uid,
    createdAt: now,
    updatedAt: now,
  };
  await saveSet(copy);
  return copy;
}
