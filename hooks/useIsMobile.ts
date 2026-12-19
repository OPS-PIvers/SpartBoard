import { useWindowSize } from './useWindowSize';

const MD_BREAKPOINT = 768;

export const useIsMobile = (): boolean => {
  const { width } = useWindowSize();
  return width > 0 && width < MD_BREAKPOINT;
};
