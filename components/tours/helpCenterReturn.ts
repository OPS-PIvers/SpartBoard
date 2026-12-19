import type { Toast } from '@/types';
import type { TourAnchorId } from '@/config/tourAnchors';
import { requestOpenHelpCenter, type TourOrigin } from './tourState';

const openTourId = 'board.help-center-toast-open' satisfies TourAnchorId;

const filed = new Map<string, string>();

export const noteFiledHelpItem = (setId: string, itemId: string): void => {
  filed.set(setId, itemId);
};

export const takeFiledHelpItem = (setId: string): string | undefined => {
  const itemId = filed.get(setId);
  filed.delete(setId);
  return itemId;
};

export const openInHelpCenterAction = (
  itemId: string,
  label: string
): NonNullable<Toast['action']> => ({
  label,
  tourId: openTourId,
  onClick: () => requestOpenHelpCenter({ selectId: itemId }),
});

export function endTourSession(
  origin: TourOrigin | undefined,
  setId: string,
  announce: (itemId: string) => void
): void {
  const itemId = takeFiledHelpItem(setId);
  if (origin === 'help-center')
    requestOpenHelpCenter(itemId ? { selectId: itemId } : {});
  else if (
    (origin === 'widget' || origin === 'subs' || origin === 'students') &&
    itemId
  )
    announce(itemId);
}
