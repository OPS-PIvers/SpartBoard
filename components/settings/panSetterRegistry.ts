import type { Point } from '@/utils/zoomPanMath';

export type PanUpdater = Point | ((previous: Point) => Point);
export type PanSetter = (next: PanUpdater) => void;

export type PanGetter = () => Point;

let panSetter: PanSetter | null = null;
let panGetter: PanGetter | null = null;

export const registerPanSetter = (setter: PanSetter): (() => void) => {
  panSetter = setter;
  return () => {
    if (panSetter === setter) panSetter = null;
  };
};

export const registerPanGetter = (getter: PanGetter): (() => void) => {
  panGetter = getter;
  return () => {
    if (panGetter === getter) panGetter = null;
  };
};

export const requestPan = (next: PanUpdater): boolean => {
  if (!panSetter) return false;
  panSetter(next);
  return true;
};

export const getPan = (): Point | null => (panGetter ? panGetter() : null);

export const isPanSetterRegistered = (): boolean => panSetter !== null;
