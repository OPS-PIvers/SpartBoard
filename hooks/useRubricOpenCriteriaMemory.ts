import { useEffect } from 'react';

export const openCriteriaMemory = new Map<string, Set<string>>();

export const useForgetOpenCriteriaOnUnmount = () =>
  useEffect(() => () => openCriteriaMemory.clear(), []);
