import type {
  ClassRoster,
  Collection,
  Dashboard,
  SharedCollectionBoardEntry,
  SharedCollectionSection,
  SubstituteShareRoster,
} from '@/types';
import { hasScheduledReminders } from './groupReminders';
import {
  startingRosterId,
  usesClass,
} from '@/components/common/useWidgetRoster';

const REMEMBERED_ROSTER_KEY = /^lastRosterIdsBy/;

export interface SharedCollectionTree {
  sections: SharedCollectionSection[];
  boards: SharedCollectionBoardEntry[];
  orderedBoards: Dashboard[];
}

const byOrder = <T extends { order?: number; name?: string }>(a: T, b: T) =>
  (a.order ?? 0) - (b.order ?? 0) || (a.name ?? '').localeCompare(b.name ?? '');

export function flattenSharedCollection(
  root: Collection,
  collections: Collection[],
  allBoards: Dashboard[]
): SharedCollectionTree {
  const sections: SharedCollectionSection[] = [];
  const boards: SharedCollectionBoardEntry[] = [];
  const orderedBoards: Dashboard[] = [];
  const seen = new Set<string>();

  const visit = (collection: Collection, parentId?: string) => {
    if (seen.has(collection.id)) return;
    seen.add(collection.id);
    sections.push({
      id: collection.id,
      name: collection.name,
      ...(collection.color !== undefined && { color: collection.color }),
      ...(parentId !== undefined && { parentId }),
    });
    for (const board of allBoards
      .filter((b) => (b.collectionId ?? null) === collection.id)
      .sort(byOrder)) {
      boards.push({
        id: board.id,
        name: board.name,
        sectionId: collection.id,
        order: boards.length,
      });
      orderedBoards.push(board);
    }
    for (const child of collections
      .filter((c) => c.parentCollectionId === collection.id)
      .sort(byOrder)) {
      visit(child, collection.id);
    }
  };

  visit(root);
  return { sections, boards, orderedBoards };
}

export function singleBoardTree(board: Dashboard): SharedCollectionTree {
  return {
    sections: [{ id: board.id, name: board.name }],
    boards: [{ id: board.id, name: board.name, sectionId: board.id, order: 0 }],
    orderedBoards: [board],
  };
}

export function collectShareRosterIds(
  boards: Dashboard[],
  rosters?: Pick<ClassRoster, 'id'>[]
): string[] {
  const ids = new Set<string>();
  for (const board of boards) {
    if (typeof board.defaultRosterId === 'string') {
      ids.add(board.defaultRosterId);
    }
    for (const widget of board.widgets) {
      const config = widget.config as Record<string, unknown>;
      if (typeof config.rosterId === 'string' && config.rosterId) {
        ids.add(config.rosterId);
      }
      if (rosters && usesClass(widget) && !config.rosterId) {
        const start = startingRosterId(rosters, board.defaultRosterId);
        if (start) ids.add(start);
      }
      for (const key of Object.keys(config)) {
        if (!REMEMBERED_ROSTER_KEY.test(key)) continue;
        const remembered = config[key];
        if (typeof remembered !== 'object' || remembered === null) continue;
        for (const value of Object.values(remembered)) {
          if (!Array.isArray(value)) continue;
          for (const id of value) if (typeof id === 'string' && id) ids.add(id);
        }
      }
    }
  }
  return [...ids];
}

export function shareClassCandidates(
  rosters: ClassRoster[],
  boardRosterIds: string[],
  withReminders: boolean
): ClassRoster[] {
  return rosters.filter(
    (r) =>
      !!r.driveFileId &&
      (boardRosterIds.includes(r.id) ||
        (withReminders && hasScheduledReminders(r)))
  );
}

export function shareRosterEntries(
  rosters: ClassRoster[],
  rosterIds: string[]
): SubstituteShareRoster[] {
  return rosters
    .filter((r) => r.driveFileId && rosterIds.includes(r.id))
    .map((r) => ({
      id: r.id,
      name: r.name,
      driveFileId: r.driveFileId as string,
    }));
}

export function boardWalkIndex(
  boards: SharedCollectionBoardEntry[] | undefined,
  boardId: string
): number {
  return (boards ?? []).findIndex((b) => b.id === boardId);
}

export function landingBoardId(
  boards: SharedCollectionBoardEntry[] | undefined,
  boardIds: string[],
  defaultBoardId?: string
): string | undefined {
  const ordered = boards ?? [];
  if (defaultBoardId && ordered.some((b) => b.id === defaultBoardId))
    return defaultBoardId;
  if (
    defaultBoardId &&
    ordered.length === 0 &&
    boardIds.includes(defaultBoardId)
  )
    return defaultBoardId;
  return ordered[0]?.id ?? boardIds[0];
}
