import { useEffect } from 'react';
import { loadHtmlToImage } from '@/utils/htmlToImage';

const WARM_DELAY_MS = 8000;

export function useWarmScreenshots(): void {
  useEffect(() => {
    const id = window.setTimeout(() => {
      loadHtmlToImage().catch(() => undefined);
    }, WARM_DELAY_MS);
    return () => window.clearTimeout(id);
  }, []);
}
