import { loadOptionalChunk } from './chunkLoadError';

export const loadHtmlToImage = () =>
  loadOptionalChunk(() => import('html-to-image'));
