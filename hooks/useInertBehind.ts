import { useLayoutEffect, type RefObject } from 'react';
import { addPageCover, type CoverScope } from '@/utils/pageCovers';

export function useInertBehind(
  rootRef: RefObject<HTMLElement | null>,
  within: CoverScope | 'nothing'
): void {
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || within === 'nothing') return undefined;
    return addPageCover(root, within);
  }, [rootRef, within]);
}
