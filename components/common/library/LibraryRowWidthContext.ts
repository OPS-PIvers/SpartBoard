import { createContext, useContext } from 'react';

export const LibraryRowWidthContext = createContext<number | null>(null);

export const ROW_COMPACT_BELOW_PX = 360;
export const ROW_TIGHT_BELOW_PX = 300;
export const ROW_TWO_ACTIONS_TIGHT_BELOW_PX = 440;

export const useCompactListRow = (isList: boolean): boolean => {
  const rowWidth = useContext(LibraryRowWidthContext);
  return isList && rowWidth != null && rowWidth < ROW_COMPACT_BELOW_PX;
};
