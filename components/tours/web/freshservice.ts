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
/** The folder a live tour's first article goes to when one with this name exists. */
export const LIVE_TOUR_FOLDER_NAME = 'SpartBoard';

/** Web tours (the default) or Help Center live tours. */
export type FreshserviceTourKind = 'web' | 'live';

/** The saved site and folder, and whether the API key secret is set. */
export interface FreshserviceStatus {
  domain: string;
  folderId: string;
  hasKey: boolean;
}

/** Who can see a new folder: 1 everyone, 2 signed-in users, 3 agents only. */
export type FreshserviceVisibility = 1 | 2 | 3;

/** Where one tour's article goes and how it is labelled. */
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

/** The site's categories and folders, plus what this tour last used. */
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

/** Only a live tour request names its kind, so web tour requests stay as they were. */
const liveOf = (kind: FreshserviceTourKind): Live =>
  kind === 'live' ? { kind: 'live' } : {};

const call = <T>(data: Request) =>
  httpsCallable<Request, T>(functions, 'freshserviceV1', {
    timeout: 130_000,
  })(data).then((r) => r.data);

/** May this person send tours to FreshService: an admin with the flag, or a tour author while it is on. */
export function useCanFreshservice(): boolean {
  const access = useTourAuthor();
  return access.author && access.passes(FRESHSERVICE_FEATURE);
}

/** Live tours are admin-made, so only an admin with the flag sends them. */
export function useCanLiveTourFreshservice(): boolean {
  const auth = useContext(AuthContext);
  return (
    auth?.isAdmin === true &&
    auth.canAccessFeature(LIVE_TOUR_FRESHSERVICE_FEATURE)
  );
}

/** The saved site and folder stay with admins (WEB_TOUR_AUTHORS.md B5); false outside an auth provider. */
export function useCanFreshserviceSettings(): boolean {
  const auth = useContext(AuthContext);
  return !!auth?.isAdmin && auth.canAccessFeature(FRESHSERVICE_FEATURE);
}

export const loadFreshserviceStatus = () =>
  call<FreshserviceStatus>({ action: 'status' });

export const saveFreshserviceSettings = (domain: string, folderId: string) =>
  call<FreshserviceStatus>({ action: 'save', domain, folderId });

/** Comma-separated words as a list, blanks dropped. */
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

/** The folder named SpartBoard, in any category; the first match wins. */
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

/** Sends the published steps to the tour's FreshService article; without options it keeps the tour's last folder and labels. */
export async function sendTourToFreshservice(
  setId: string,
  labels: StepsLabels,
  published?: GuidedLearningSet,
  options?: ArticleOptions
): Promise<SendResult> {
  // Ask first, so a site with no FreshService setup never downloads the pictures.
  const status = await loadFreshserviceStatus();
  if (!status.hasKey || !status.domain || !status.folderId)
    return { kind: 'not-set-up' };
  const set = published ?? (await loadPublishedTour(setId))?.set;
  if (!set) throw new Error('The tour is not published');
  // JPEG keeps a long tour under the callable's 10 MB request limit.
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

/** Sends a published live tour's steps to its FreshService article; without options it keeps the last folder and labels. */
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

/** After a live tour is published again, its article follows; a tour never sent, or a web tour, is left alone. */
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
