import type { SharedCollection } from '@/types';

export interface SubShareNavBoard {
  id: string;
  name: string;
}

export interface SubShareNavSection {
  id: string;
  name: string;
  boards: SubShareNavBoard[];
}

export interface SubShareNav {
  sections: SubShareNavSection[];
  order: string[];
  defaultBoardId: string | null;
}

export function pickLandingBoard(
  order: string[],
  defaultBoardId: string | null | undefined
): string | null {
  if (defaultBoardId && order.includes(defaultBoardId)) return defaultBoardId;
  return order[0] ?? null;
}

export type SubShareNavSource = Pick<
  SharedCollection,
  'boardIds' | 'boards' | 'sections' | 'defaultBoardId'
>;

export function buildSubShareNav(
  share: SubShareNavSource,
  fallbackName: (boardId: string) => string
): SubShareNav {
  const rawIds = Array.isArray(share.boardIds) ? share.boardIds : [];
  const entries = Array.isArray(share.boards) ? share.boards : [];
  const defaultBoardId = share.defaultBoardId ?? null;

  const walk = rawIds.filter((id, i) => rawIds.indexOf(id) === i);
  const byId = new Map(entries.map((e) => [e.id, e]));
  const nameFor = (id: string) => {
    const recorded = byId.get(id)?.name?.trim();
    if (recorded !== undefined && recorded.length > 0) return recorded;
    return fallbackName(id);
  };

  const flatten = (sections: SubShareNavSection[]) =>
    sections.flatMap((s) => s.boards.map((b) => b.id));

  if (entries.length === 0 || !Array.isArray(share.sections)) {
    const sections = [
      {
        id: '',
        name: '',
        boards: walk.map((id) => ({ id, name: nameFor(id) })),
      },
    ];
    return { sections, order: flatten(sections), defaultBoardId };
  }

  const sectionOrder = share.sections.map((s) => s.id);
  const grouped = new Map<string, SubShareNavBoard[]>();
  for (const id of walk) {
    const raw = byId.get(id)?.sectionId ?? '';
    const sectionId = sectionOrder.includes(raw)
      ? raw
      : (sectionOrder[0] ?? '');
    const board = { id, name: nameFor(id) };
    const bucket = grouped.get(sectionId);
    if (bucket) bucket.push(board);
    else grouped.set(sectionId, [board]);
  }

  const sections = share.sections
    .map((s) => ({
      id: s.id,
      name: s.name ?? '',
      boards: grouped.get(s.id) ?? [],
    }))
    .filter((s) => s.boards.length > 0);

  return { sections, order: flatten(sections), defaultBoardId };
}
