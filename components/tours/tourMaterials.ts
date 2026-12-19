import { useEffect, useLayoutEffect, useRef } from 'react';
import type { TourMaterialKind } from '@/types';

export const TOUR_OPEN_MATERIAL_EVENT = 'spart:tour-open-material';

export interface TourOpenMaterialRequest {
  widgetId: string;
  kind: TourMaterialKind;
  itemId: string;
}

export const requestOpenTourMaterial = (req: TourOpenMaterialRequest): void => {
  window.dispatchEvent(
    new CustomEvent<TourOpenMaterialRequest>(TOUR_OPEN_MATERIAL_EVENT, {
      detail: req,
    })
  );
};

const openNow = new Map<string, { kind: TourMaterialKind; itemId: string }>();

export const getOpenTourMaterials = (): ReadonlyMap<
  string,
  { kind: TourMaterialKind; itemId: string }
> => openNow;

export function useTourMaterialEditor(
  widgetId: string,
  kind: TourMaterialKind,
  openItemId: string | null | undefined,
  open: (itemId: string) => void
): void {
  const openRef = useRef(open);
  useLayoutEffect(() => {
    openRef.current = open;
  });
  useEffect(() => {
    const onOpen = (e: Event) => {
      const req = (e as CustomEvent<TourOpenMaterialRequest>).detail;
      if (req.widgetId === widgetId && req.kind === kind)
        openRef.current(req.itemId);
    };
    window.addEventListener(TOUR_OPEN_MATERIAL_EVENT, onOpen);
    return () => window.removeEventListener(TOUR_OPEN_MATERIAL_EVENT, onOpen);
  }, [widgetId, kind]);
  useEffect(() => {
    if (openItemId) openNow.set(widgetId, { kind, itemId: openItemId });
    else openNow.delete(widgetId);
    return () => {
      openNow.delete(widgetId);
    };
  }, [widgetId, kind, openItemId]);
}
