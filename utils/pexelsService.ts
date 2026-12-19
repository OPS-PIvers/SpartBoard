import { httpsCallable } from 'firebase/functions';
import { functions } from '@/config/firebase';

export interface PexelsPhoto {
  id: number;
  photographer: string;
  alt: string;
  src: {
    original: string;
    large2x: string;
    medium: string;
  };
}

export interface PexelsSearchResponse {
  photos: PexelsPhoto[];
  total_results: number;
  page: number;
  per_page: number;
  next_page?: string;
}

interface PexelsLookup {
  query: string;
  page: number;
  perPage: number;
}

async function pexelsLookup(req: PexelsLookup): Promise<PexelsSearchResponse> {
  const lookup = httpsCallable<PexelsLookup, PexelsSearchResponse>(
    functions,
    'pexelsPhotosV1'
  );
  return (await lookup(req)).data;
}

export function searchPhotos(
  query: string,
  page = 1,
  perPage = 24
): Promise<PexelsSearchResponse> {
  return pexelsLookup({ query, page, perPage });
}

export function getCuratedPhotos(
  page = 1,
  perPage = 24
): Promise<PexelsSearchResponse> {
  return pexelsLookup({ query: '', page, perPage });
}
