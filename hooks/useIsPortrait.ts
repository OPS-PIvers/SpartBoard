import { useMediaQuery } from '@/hooks/useMediaQuery';

export const useIsPortrait = (): boolean =>
  useMediaQuery('(orientation: portrait)');
