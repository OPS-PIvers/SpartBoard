import type { SubShareContentKind } from '@/types';

export const SHARE_SUBCOLLECTIONS = ['boards', 'content', 'keys'] as const;

export function subShareContentId(
  kind: SubShareContentKind,
  itemId: string
): string {
  return `${kind}_${itemId}`;
}
