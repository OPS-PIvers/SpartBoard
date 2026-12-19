import { useContext } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '@/config/firebase';
import { logError } from '@/utils/logError';
import { AuthContext } from '@/context/AuthContextValue';
import type { GuidedLearningSet } from '@/types';
import {
  STEPS_LABELS_EN,
  type StepsLabels,
} from '@/components/tours/steps/stepsModel';
import { loadPublishedTour } from '@/components/tours/publishedTours';
import {
  articleExtrasOf,
  buildStepsArticle,
  liveTourExportParts,
  webTourExportParts,
} from './stepsHtmlExport';
import { useTourAuthor } from './useTourAuthor';
import {
  isLiveTourSet,
  isWebTourSet,
} from '@/components/widgets/GuidedLearning/utils/liveTour';
import { freshArticleOf } from './freshserviceArticles';

export const FRESHSERVICE_FEATURE = 'freshservice-sync';
export const LIVE_TOUR_FRESHSERVICE_FEATURE = 'live-tour-freshservice';
export const LIVE_TOUR_FOLDER_NAME = 'SpartBoard';

export type FreshserviceTourKind = 'web' | 'live';

export interface FreshserviceStatus {
  domain: string;
  folderId: string;
  hasKey: boolean;
}

export type FreshserviceVisibility = 1 | 2 | 3;

export interface ArticleOptions {
  folderId: string;
  tags: string[];
  keywords: string[];
}

export interface FreshserviceFolder {
  id: string;
  name: string;
  visibility: number;
}

export interface FreshserviceCategory {
  id: string;
  name: string;
  folders: FreshserviceFolder[];
}

export interface FreshserviceCatalog {
  ready: boolean;
  categories: FreshserviceCategory[];
  defaultFolderId: string;
  saved: ArticleOptions | null;
}

type Live = { kind?: 'live' };

type Request =
  | { action: 'status' }
  | { action: 'save'; domain: string; folderId: string }
  | ({ action: 'catalog'; setId: string } & Live)
  | ({ action: 'createCategory'; name: string } & Live)
  | ({
      action: 'createFolder';
      categoryId: string;
      name: string;
      visibility: FreshserviceVisibility;
    } & Live)
  | ({
      action: 'send';
      setId: string;
      html: string;
      options?: ArticleOptions;
    } & Live);

const liveOf = (kind: FreshserviceTourKind): Live =>
  kind === 'live' ? { kind: 'live' } : {};

const call = <T>(data: Request) =>
  httpsCallable<Request, T>(functions, 'freshserviceV1', {
    timeout: 130_000,
  })(data).then((r) => r.data);

export function useCanFreshservice(): boolean {
  const access = useTourAuthor();
  return access.author && access.passes(FRESHSERVICE_FEATURE);
}

export function useCanLiveTourFreshservice(): boolean {
  const auth = useContext(AuthContext);
  return (
    auth?.isAdmin === true &&
    auth.canAccessFeature(LIVE_TOUR_FRESHSERVICE_FEATURE)
  );
}

export function useCanFreshserviceSettings(): boolean {
  const auth = useContext(AuthContext);
  return !!auth?.isAdmin && auth.canAccessFeature(FRESHSERVICE_FEATURE);
}

export const loadFreshserviceStatus = () =>
  call<FreshserviceStatus>({ action: 'status' });

export const saveFreshserviceSettings = (domain: string, folderId: string) =>
  call<FreshserviceStatus>({ action: 'save', domain, folderId });

export const termsOf = (text: string): string[] =>
  text
    .split(',')
    .map((t) => t.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

export const loadFreshserviceCatalog = (
  setId: string,
  kind: FreshserviceTourKind = 'web'
) => call<FreshserviceCatalog>({ action: 'catalog', setId, ...liveOf(kind) });

export const createFreshserviceCategory = (
  name: string,
  kind: FreshserviceTourKind = 'web'
) =>
  call<{ id: string | null }>({
    action: 'createCategory',
    name,
    ...liveOf(kind),
  });

export const createFreshserviceFolder = (
  categoryId: string,
  name: string,
  visibility: FreshserviceVisibility,
  kind: FreshserviceTourKind = 'web'
) =>
  call<{ id: string | null }>({
    action: 'createFolder',
    categoryId,
    name,
    visibility,
    ...liveOf(kind),
  });

export function liveTourFolderOf(
  categories: readonly FreshserviceCategory[]
): string | null {
  const want = LIVE_TOUR_FOLDER_NAME.toLowerCase();
  for (const c of categories)
    for (const f of c.folders)
      if (f.name.trim().toLowerCase() === want) return f.id;
  return null;
}

export type SendResult =
  { kind: 'sent'; missing: number } | { kind: 'not-set-up' };

export async function sendTourToFreshservice(
  setId: string,
  labels: StepsLabels,
  published?: GuidedLearningSet,
  options?: ArticleOptions
): Promise<SendResult> {
  const status = await loadFreshserviceStatus();
  if (!status.hasKey || !status.domain || !status.folderId)
    return { kind: 'not-set-up' };
  const set = published ?? (await loadPublishedTour(setId))?.set;
  if (!set) throw new Error('The tour is not published');
  const { steps, pictures, missing } = await webTourExportParts(
    setId,
    set,
    true
  );
  const res = await call<{ sent: boolean }>({
    action: 'send',
    setId,
    html: buildStepsArticle(steps, pictures, labels, articleExtrasOf(set)),
    ...(options ? { options } : {}),
  });
  return res.sent ? { kind: 'sent', missing } : { kind: 'not-set-up' };
}

export async function sendLiveTourToFreshservice(
  setId: string,
  labels: StepsLabels,
  published?: GuidedLearningSet,
  options?: ArticleOptions
): Promise<SendResult> {
  const status = await loadFreshserviceStatus();
  if (!status.hasKey || !status.domain || !status.folderId)
    return { kind: 'not-set-up' };
  const set = published ?? (await loadPublishedTour(setId))?.set;
  if (!set) throw new Error('The tour is not published');
  const { steps, pictures, missing } = await liveTourExportParts(set);
  const res = await call<{ sent: boolean }>({
    action: 'send',
    setId,
    html: buildStepsArticle(steps, pictures, labels, {
      startHost: window.location.host,
    }),
    ...(options ? { options } : {}),
    kind: 'live',
  });
  return res.sent ? { kind: 'sent', missing } : { kind: 'not-set-up' };
}

export async function refreshLiveTourArticle(setId: string): Promise<void> {
  try {
    const snap = await getDoc(doc(db, 'freshservice_articles', setId));
    if (!freshArticleOf(snap.data())) return;
    const set = (await loadPublishedTour(setId))?.set;
    if (!set || isWebTourSet(set) || !isLiveTourSet(set)) return;
    await sendLiveTourToFreshservice(setId, STEPS_LABELS_EN, set);
  } catch (err) {
    logError('refreshLiveTourArticle', err, { setId });
  }
}
