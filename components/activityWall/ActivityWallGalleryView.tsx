import { activityWallGalleryShareId } from '@/utils/publicPagePaths';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { db } from '@/config/firebase';
import { useStudentTokenFirstName } from './engagement/useStudentTokenFirstName';
import { useGuestFirebaseUser } from '@/hooks/useGuestFirebaseUser';
import {
  normalizeActivityWallSession,
  normalizeActivityWallSubmission,
} from '@/utils/activityWallNormalize';
import { isPhotoWall } from '@/utils/activityWallTypes';
import {
  LayoutRouter,
  WALL_IMAGE_SIZE_LABEL,
  isWallImageSize,
  nextWallImageSize,
  type WallImageSize,
  prepareSubmissions,
} from '@/components/activityWall/render';
import {
  makeEngagementFooter,
  useWallEngagement,
  type EngagementFlags,
  type WallEngagement,
} from '@/components/activityWall/engagement';

import type {
  ActivityWallIdentificationMode,
  ActivityWallSession,
  ActivityWallSubmission,
  SharedActivityWall,
} from '@/types';
import { Spinner } from '@/components/common/Spinner';
import { PageLoader } from '@/components/common/PageLoader';

const IMAGE_SIZE_STORAGE_KEY = 'activity_wall_gallery_image_size';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'expired' }
  | { kind: 'revoked' }
  | { kind: 'not-found' }
  // Firestore now denies reads on revoked/expired shares at the rules layer,
  // so the client can no longer inspect the doc to tell revoked from expired
  // from wrong-link — all three surface as `permission-denied`. We collapse
  // them into a single honest "no longer available" state rather than
  // mislabelling every denied read as a malformed/incorrect link.
  | { kind: 'unavailable' }
  | { kind: 'ready'; share: SharedActivityWall };

const isPermissionDenied = (err: unknown): boolean =>
  typeof err === 'object' &&
  err !== null &&
  (err as { code?: unknown }).code === 'permission-denied';

const isShareDoc = (raw: unknown): raw is SharedActivityWall => {
  if (typeof raw !== 'object' || raw === null) return false;
  const r = raw as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    typeof r.sessionId === 'string' &&
    typeof r.originalAuthor === 'string' &&
    typeof r.title === 'string' &&
    typeof r.prompt === 'string' &&
    (r.mode === undefined || r.mode === 'text' || r.mode === 'photo') &&
    (r.identificationMode === undefined ||
      r.identificationMode === 'anonymous' ||
      r.identificationMode === 'name' ||
      r.identificationMode === 'pin' ||
      r.identificationMode === 'name-pin') &&
    typeof r.allowComments === 'boolean' &&
    typeof r.allowCommentResponses === 'boolean' &&
    typeof r.allowLikes === 'boolean' &&
    typeof r.createdAt === 'number' &&
    (r.expiresAt === null || typeof r.expiresAt === 'number')
  );
};

const resolveEngagementFlags = (
  session: ActivityWallSession | null,
  share: SharedActivityWall
): EngagementFlags => {
  const fromSession =
    session &&
    (session.allowLikes !== undefined ||
      session.allowComments !== undefined ||
      session.allowCommentResponses !== undefined);
  if (fromSession) {
    return {
      allowLikes: session.allowLikes ?? false,
      allowComments: session.allowComments ?? false,
      allowCommentResponses: session.allowCommentResponses ?? false,
    };
  }
  return {
    allowLikes: share.allowLikes,
    allowComments: share.allowComments,
    allowCommentResponses: share.allowCommentResponses,
  };
};

interface RawSubmissionDoc {
  id: string;
  data: Partial<ActivityWallSubmission>;
}

export const ActivityWallGalleryView: React.FC = () => {
  const shareId = useMemo(
    () => activityWallGalleryShareId(window.location.pathname),
    []
  );
  const viewer = useGuestFirebaseUser('ActivityWallGallery').user;
  const [state, setState] = useState<LoadState>(
    shareId ? { kind: 'loading' } : { kind: 'not-found' }
  );
  const [rawSubmissions, setRawSubmissions] = useState<RawSubmissionDoc[]>([]);
  const [submissionsReady, setSubmissionsReady] = useState(false);
  const [session, setSession] = useState<ActivityWallSession | null>(null);
  const [driveSigninHint, setDriveSigninHint] = useState(false);

  useEffect(() => {
    if (!shareId || !viewer) return;
    let cancelled = false;
    void (async () => {
      try {
        const snap = await getDoc(doc(db, 'shared_activity_walls', shareId));
        if (cancelled) return;
        if (!snap.exists()) {
          setState({ kind: 'not-found' });
          return;
        }
        const raw = snap.data();
        if (!isShareDoc(raw)) {
          setState({ kind: 'not-found' });
          return;
        }
        if (raw.revoked === true) {
          setState({ kind: 'revoked' });
          return;
        }
        if (raw.expiresAt !== null && raw.expiresAt <= Date.now()) {
          setState({ kind: 'expired' });
          return;
        }
        setState({ kind: 'ready', share: raw });
      } catch (err) {
        console.error('[ActivityWallGallery] Failed to load share doc:', err);
        if (cancelled) return;
        setState({
          kind: isPermissionDenied(err) ? 'unavailable' : 'not-found',
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [shareId, viewer]);

  useEffect(() => {
    if (state.kind !== 'ready' || !viewer) return;
    const { sessionId } = state.share;
    const submissionsRef = query(
      collection(db, 'activity_wall_sessions', sessionId, 'submissions'),
      where('status', '==', 'approved')
    );
    const unsubscribe = onSnapshot(
      submissionsRef,
      (snap) => {
        setRawSubmissions(
          snap.docs.map((d) => ({
            id: d.id,
            data: d.data(),
          }))
        );
        setSubmissionsReady(true);
      },
      (err) => {
        console.error('[ActivityWallGallery] Submissions snapshot error:', err);
        setSubmissionsReady(true);
      }
    );
    return unsubscribe;
  }, [state, viewer]);

  useEffect(() => {
    if (state.kind !== 'ready' || !viewer) return;
    const { sessionId } = state.share;
    const unsubscribe = onSnapshot(
      doc(db, 'activity_wall_sessions', sessionId),
      (snap) => {
        if (!snap.exists()) return;
        setSession(normalizeActivityWallSession(sessionId, snap.data()));
      },
      (err) => {
        console.error('[ActivityWallGallery] Session snapshot error:', err);
      }
    );
    return unsubscribe;
  }, [state, viewer]);

  const share = state.kind === 'ready' ? state.share : null;
  const flags = useMemo(
    () =>
      share
        ? resolveEngagementFlags(session, share)
        : {
            allowLikes: false,
            allowComments: false,
            allowCommentResponses: false,
          },
    [session, share]
  );
  const engagement = useWallEngagement(
    share && viewer ? share.sessionId : null,
    viewer?.uid ?? null,
    { likes: flags.allowLikes, comments: flags.allowComments }
  );

  const photoWall = !!session && isPhotoWall(session);
  const visibleSubmissions = useMemo(
    () =>
      prepareSubmissions(
        rawSubmissions.map((d) =>
          normalizeActivityWallSubmission(d.id, d.data, photoWall)
        ),
        'gallery'
      ),
    [rawSubmissions, photoWall]
  );

  const driveVisibility = session?.driveVisibility;
  const handleMediaError = useCallback(
    (submission: ActivityWallSubmission) => {
      if (submission.archiveStatus !== 'archived') return;
      const isDomainPermission =
        submission.drivePermission !== undefined
          ? submission.drivePermission === 'domain'
          : driveVisibility === 'domain';
      if (isDomainPermission) setDriveSigninHint(true);
    },
    [driveVisibility]
  );

  if (!shareId || state.kind === 'not-found') {
    return (
      <div className="min-h-screen bg-slate-900 text-white flex items-center justify-center p-6 text-center">
        This gallery isn&apos;t available. The link may be incorrect or has been
        removed.
      </div>
    );
  }

  if (state.kind === 'expired') {
    return (
      <div className="min-h-screen bg-slate-900 text-white flex items-center justify-center p-6 text-center">
        This gallery link has expired.
      </div>
    );
  }

  if (state.kind === 'revoked') {
    return (
      <div className="min-h-screen bg-slate-900 text-white flex items-center justify-center p-6 text-center">
        This gallery link has been turned off by the teacher.
      </div>
    );
  }

  if (state.kind === 'unavailable') {
    return (
      <div className="min-h-screen bg-slate-900 text-white flex items-center justify-center p-6 text-center">
        This gallery is no longer available. The teacher may have turned it off
        or the link may have expired.
      </div>
    );
  }

  if (state.kind === 'loading' || !viewer) {
    return <PageLoader label="Loading gallery…" className="bg-slate-100" />;
  }

  const effectiveSession =
    session ?? normalizeActivityWallSession(state.share.sessionId, {});

  return (
    <GalleryReady
      share={state.share}
      viewer={viewer}
      session={effectiveSession}
      submissions={visibleSubmissions}
      submissionsReady={submissionsReady}
      engagement={engagement}
      flags={flags}
      identificationMode={
        session?.identificationMode ??
        state.share.identificationMode ??
        'anonymous'
      }
      driveSigninHint={driveSigninHint}
      onMediaError={handleMediaError}
    />
  );
};

export interface GalleryReadyProps {
  share: SharedActivityWall;
  viewer: User;
  session: ActivityWallSession;
  submissions: ActivityWallSubmission[];
  submissionsReady: boolean;
  engagement: WallEngagement;
  flags: EngagementFlags;
  identificationMode: ActivityWallIdentificationMode;
  driveSigninHint: boolean;
  onMediaError: (submission: ActivityWallSubmission) => void;
}

export const GalleryReady: React.FC<GalleryReadyProps> = ({
  share,
  viewer,
  session,
  submissions,
  submissionsReady,
  engagement,
  flags,
  identificationMode,
  driveSigninHint,
  onMediaError,
}) => {
  useEffect(() => {
    document.body.dataset.chromeFree = 'true';
    return () => {
      delete document.body.dataset.chromeFree;
    };
  }, []);

  const [imageSize, setImageSizeState] = useState<WallImageSize>(() => {
    try {
      const stored = localStorage.getItem(IMAGE_SIZE_STORAGE_KEY);
      return isWallImageSize(stored) ? stored : 'medium';
    } catch {
      return 'medium';
    }
  });
  const setImageSize = useCallback((size: WallImageSize) => {
    setImageSizeState(size);
    try {
      localStorage.setItem(IMAGE_SIZE_STORAGE_KEY, size);
    } catch {
      // Storage unavailable (private mode); the choice just won't persist.
    }
  }, []);
  const showNames = session.showNames ?? false;
  const canWrite = !viewer.isAnonymous;
  const studentFirstName = useStudentTokenFirstName(viewer);
  const accountFirstName = viewer.displayName?.trim().split(' ')[0] ?? '';
  const tokenFirstName =
    studentFirstName ??
    (viewer.isAnonymous
      ? undefined
      : accountFirstName !== ''
        ? accountFirstName
        : 'Guest');
  const renderFooter = useMemo(
    () =>
      makeEngagementFooter({
        viewerUid: viewer.uid,
        canWrite,
        flags,
        identificationMode,
        participantLabel: tokenFirstName,
        showNames,
        engagement,
      }),
    [
      viewer.uid,
      canWrite,
      flags,
      identificationMode,
      tokenFirstName,
      showNames,
      engagement,
    ]
  );

  return (
    <div
      data-chrome-free="true"
      className="h-screen h-dvh overflow-y-auto bg-slate-900 flex flex-col"
    >
      <header className="shrink-0 bg-brand-blue-primary text-white">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2.5 sm:px-5 sm:py-3">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-lg font-black sm:text-2xl">
              {share.title}
            </h1>
            {share.prompt && (
              <p className="truncate text-sm text-white/90 sm:text-base">
                {share.prompt}
              </p>
            )}
          </div>
          <button
            // no-tour-anchor: student wall gallery image-size toggle, which never shows on the board
            type="button"
            onClick={() => setImageSize(nextWallImageSize(imageSize))}
            aria-label={`Image size: ${WALL_IMAGE_SIZE_LABEL[imageSize]}. Click to change.`}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-white/15 px-3 py-1 text-sm font-bold transition-colors hover:bg-white/25 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <ImageIcon aria-hidden="true" className="h-4 w-4" />
            <span className="hidden sm:inline">Images:</span>{' '}
            {WALL_IMAGE_SIZE_LABEL[imageSize]}
          </button>
          <span className="shrink-0 whitespace-nowrap rounded-full bg-white/15 px-3 py-1 text-sm font-bold">
            {submissions.length} post{submissions.length === 1 ? '' : 's'}
          </span>
        </div>
      </header>

      <main role="main" className="min-h-0 flex-1">
        {!submissionsReady ? (
          <div className="flex h-full items-center justify-center text-slate-300">
            <Spinner size="md" className="mr-2" />
            Loading submissions…
          </div>
        ) : submissions.length === 0 ? (
          <div className="flex h-full items-center justify-center px-6 text-center text-slate-300">
            No submissions yet.
          </div>
        ) : (
          <div className="relative flex h-full flex-col">
            <div
              className="relative min-h-0 flex-1"
              style={{ minHeight: '50vh' }}
            >
              <LayoutRouter
                session={session}
                submissions={submissions}
                mode="gallery"
                showNames={showNames}
                imageSize={imageSize}
                onMediaError={onMediaError}
                renderFooter={renderFooter}
              />
              {driveSigninHint && (
                <div className="absolute inset-x-0 bottom-0 bg-amber-400/95 px-4 py-2 text-center text-xs font-bold text-slate-900">
                  Sign in to your school Google account in this browser to see
                  photos.
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
