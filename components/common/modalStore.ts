import { useSyncExternalStore } from 'react';

let openModalCount = 0;
const listeners = new Set<() => void>();

const notify = (): void => {
  for (const listener of listeners) listener();
};

export const incrementOpenModalCount = (): number => {
  openModalCount += 1;
  notify();
  return openModalCount;
};

export const decrementOpenModalCount = (): number => {
  if (openModalCount === 0) {
    if (import.meta.env.DEV) {
      console.warn(
        '[modalStore] decrementOpenModalCount called while count is 0'
      );
    }
    return 0;
  }
  openModalCount -= 1;
  notify();
  return openModalCount;
};

export const getOpenModalCount = (): number => openModalCount;

const subscribeToOpenModalCount = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useHasOpenModal = (): boolean =>
  useSyncExternalStore(subscribeToOpenModalCount, getOpenModalCount, () => 0) >
  0;

const modalLayers: symbol[] = [];

export const pushModalLayer = (): symbol => {
  const token = Symbol('modal-layer');
  modalLayers.push(token);
  return token;
};

export const popModalLayer = (token: symbol): void => {
  const i = modalLayers.indexOf(token);
  if (i !== -1) modalLayers.splice(i, 1);
};

export const isTopModalLayer = (token: symbol): boolean =>
  modalLayers[modalLayers.length - 1] === token;
