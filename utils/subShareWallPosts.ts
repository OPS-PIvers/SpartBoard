import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import { getDownloadURL, ref as storageRef } from 'firebase/storage';
import { db, storage } from '@/config/firebase';
import { activityWallSessionId } from '@/utils/activityWallLinks';
import { isPhotoWall } from '@/utils/activityWallTypes';
import {
  normalizeActivityWallSubmission,
  normalizeActivityWallLibraryEntry,
} from '@/utils/activityWallNormalize';
import {
  isArchived,
  isSafeHttpUrl,
} from '@/components/activityWall/render/useMediaUrl';
import { logError } from '@/utils/logError';
import type { ActivityWallSubmission } from '@/types';

const STORAGE_BACKED_TYPES = new Set(['photo', 'video', 'file']);

function storagePathOf(post: ActivityWallSubmission): string | null {
  if (isArchived(post)) return null;
  if (!STORAGE_BACKED_TYPES.has(post.type ?? 'text')) return null;
  const path = post.storagePath;
  if (!path || isSafeHttpUrl(path)) return null;
  return path;
}

async function withMediaUrl(
  post: ActivityWallSubmission
): Promise<ActivityWallSubmission> {
  const path = storagePathOf(post);
  if (!path) return post;
  try {
    const url = await getDownloadURL(storageRef(storage, path));
    return { ...post, storagePath: url };
  } catch (err) {
    logError('subShareWallPosts.media', err, { submissionId: post.id });
    return post;
  }
}

export function wallPostsReader(
  hostUid: string | undefined
): ((activityId: string) => Promise<unknown>) | undefined {
  if (!hostUid) return undefined;
  return async (activityId) => {
    const entrySnap = await getDoc(
      doc(db, 'users', hostUid, 'activity_wall_activities', activityId)
    );
    if (!entrySnap.exists()) throw new Error('activity wall not found');
    const entry = normalizeActivityWallLibraryEntry(
      entrySnap.id,
      entrySnap.data()
    );
    const sessionId = activityWallSessionId(hostUid, activityId);
    const snap = await getDocs(
      collection(db, 'activity_wall_sessions', sessionId, 'submissions')
    );
    const approved = snap.docs
      .map((docSnap) =>
        normalizeActivityWallSubmission(
          docSnap.id,
          docSnap.data(),
          isPhotoWall(entry)
        )
      )
      .filter((post) => post.status === 'approved');
    return Promise.all(approved.map(withMediaUrl));
  };
}
