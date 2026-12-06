// The Playground's Activity Wall views: the real widget, dialogs and student pages on the sample walls.
import React, { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import type {
  ActivityWallComment,
  ActivityWallSubmission,
  SharedActivityWall,
  WidgetData,
} from '@/types';
import { ActivityWallWidget } from '@/components/widgets/ActivityWall/Widget';
import { WallEditorModal } from '@/components/widgets/ActivityWall/editor/WallEditorModal';
import { ActivityWallShareModal } from '@/components/widgets/ActivityWall/ShareModal';
import { ModerationDrawer } from '@/components/widgets/ActivityWall/ModerationDrawer';
import { GalleryReady } from '@/components/activityWall/ActivityWallGalleryView';
import { StudentWallView } from '@/components/activityWall/ActivityWallStudentApp';
import { ComposerSheet } from '@/components/activityWall/submission/ComposerSheet';
import {
  makeEngagementFooter,
  type WallEngagement,
} from '@/components/activityWall/engagement';
import type { WallImageSize } from '@/components/activityWall/render';
import { mirrorSessionFromEntry } from '@/utils/activityWallNormalize';
import {
  activityWallSessionId,
  buildStudentWallLink,
} from '@/utils/activityWallLinks';
import { HARNESS_UID } from './widgetGrader/fixtures/types';
import {
  SAMPLE_COMMENTS,
  SAMPLE_LIKES,
  STRESS_WALLS,
  TYPICAL_WALLS,
  findSampleWall,
  type SampleWall,
} from './widgetGrader/fixtures/activityWallSamples';

const noop = (): void => undefined;
const resolved = (): Promise<void> => Promise.resolve();

/** The sample walls for the Frame's Data choice; views seed Typical for Empty, so these match. */
const sampleWalls = (): readonly SampleWall[] =>
  new URLSearchParams(window.location.search).get('fixture') === 'stress'
    ? STRESS_WALLS
    : TYPICAL_WALLS;

const wall = (id: string): SampleWall => findSampleWall(sampleWalls(), id);

const widgetFor = (wallId: string | null): WidgetData => ({
  id: `playground-wall-${wallId ?? 'library'}`,
  type: 'activity-wall',
  x: 0,
  y: 0,
  w: 900,
  h: 600,
  z: 1,
  flipped: false,
  config: { activeActivityId: wallId },
});

/** The real widget face open on one sample wall, or on its library, read from the Frame's seeded walls. */
export const WallOnBoard: React.FC<{ wallId: string | null }> = ({
  wallId,
}) => {
  const widget = useMemo(() => widgetFor(wallId), [wallId]);
  return <ActivityWallWidget widget={widget} />;
};

export const WallEditorScene: React.FC = () => {
  const { entry } = wall('wall-columns');
  return (
    <>
      <WallOnBoard wallId={entry.id} />
      <WallEditorModal
        open
        entry={entry}
        widgetId="playground-wall-editor"
        widgetType="activity-wall"
        onClose={noop}
        onSaved={noop}
        save={resolved}
      />
    </>
  );
};

export const WallShareScene: React.FC = () => {
  const { entry } = wall('wall-1');
  const sessionId = activityWallSessionId(HARNESS_UID, entry.id);
  return (
    <>
      <WallOnBoard wallId={entry.id} />
      <ActivityWallShareModal
        isOpen
        onClose={noop}
        entry={entry}
        sessionId={sessionId}
        teacherUid={HARNESS_UID}
        studentUrl={buildStudentWallLink(
          window.location.origin,
          sessionId,
          entry.allowGuests ?? false
        )}
        onAddQr={noop}
      />
    </>
  );
};

export const WallModerationScene: React.FC = () => {
  const { entry, posts } = wall('wall-moderated');
  return (
    <>
      <WallOnBoard wallId={entry.id} />
      <ModerationDrawer
        open
        onClose={noop}
        submissions={posts}
        onApprove={noop}
        onReject={noop}
        onDelete={noop}
        onPin={noop}
        onEdit={noop}
      />
    </>
  );
};

const commentsBySubmission = (
  comments: readonly ActivityWallComment[]
): Map<string, ActivityWallComment[]> => {
  const map = new Map<string, ActivityWallComment[]>();
  for (const c of comments)
    map.set(c.submissionId, [...(map.get(c.submissionId) ?? []), c]);
  return map;
};

const sampleEngagement = (
  posts: readonly ActivityWallSubmission[]
): WallEngagement => {
  // The samples name posts by place on the typical wall, so Stress gets them too.
  const atPlace = (id: string) => posts[Number(id.split('-').pop())]?.id ?? id;
  return {
    likeIndex: new Map(
      posts.map((p, i) => [
        p.id,
        {
          count: SAMPLE_LIKES.get(`p-${i}`) ?? (i * 3) % 5,
          viewerLiked: i === 1,
        },
      ])
    ),
    commentsBySubmission: commentsBySubmission(
      SAMPLE_COMMENTS.map((c) => ({
        ...c,
        submissionId: atPlace(c.submissionId),
      }))
    ),
    toggleLike: resolved,
    postComment: resolved,
  };
};

const FLAGS = {
  allowLikes: true,
  allowComments: true,
  allowCommentResponses: true,
};

const approved = (posts: ActivityWallSubmission[]) =>
  posts.filter((p) => p.status === 'approved');

const VIEWER = {
  uid: 'playground-viewer',
  isAnonymous: false,
  displayName: 'Ava Lindgren',
  getIdTokenResult: () => Promise.resolve({ claims: {} }),
} as unknown as User;

/** The public gallery a teacher shares, with likes and comments. */
export const WallGalleryScene: React.FC = () => {
  const { entry, posts } = wall('wall-1');
  const session = mirrorSessionFromEntry(entry, HARNESS_UID);
  const shown = approved(posts);
  const share: SharedActivityWall = {
    id: 'playground-share',
    sessionId: session.id,
    originalAuthor: HARNESS_UID,
    title: entry.title,
    prompt: entry.prompt,
    mode: entry.mode,
    identificationMode: entry.identificationMode,
    allowComments: true,
    allowCommentResponses: true,
    allowLikes: true,
    expiresAt: null,
    createdAt: entry.createdAt,
  };
  return (
    <GalleryReady
      share={share}
      viewer={VIEWER}
      session={session}
      submissions={shown}
      submissionsReady
      engagement={sampleEngagement(posts)}
      flags={FLAGS}
      identificationMode={entry.identificationMode}
      driveSigninHint={false}
      onMediaError={noop}
    />
  );
};

/** A student's wall page, optionally with the post composer open. */
export const WallStudentScene: React.FC<{
  wallId?: string;
  composer?: boolean;
}> = ({ wallId = 'wall-1', composer = false }) => {
  const { entry, posts } = wall(wallId);
  const session = mirrorSessionFromEntry(entry, HARNESS_UID, {
    timelineDates: true,
  });
  const shown = approved(posts);
  const [imageSize, setImageSize] = useState<WallImageSize>('medium');
  const renderFooter = makeEngagementFooter({
    viewerUid: VIEWER.uid,
    canWrite: true,
    flags: FLAGS,
    identificationMode: entry.identificationMode,
    participantLabel: 'Ava L.',
    showNames: entry.showNames ?? false,
    engagement: sampleEngagement(posts),
  });
  return (
    <StudentWallView
      wall={session}
      posts={shown}
      uid={VIEWER.uid}
      wallVisible
      notice={null}
      imageSize={imageSize}
      onImageSizeChange={setImageSize}
      onAddAt={noop}
      renderFooter={renderFooter}
      composer={
        composer && (
          <ComposerSheet
            session={session}
            editing={undefined}
            onSubmit={noop}
            onClose={noop}
            busy={false}
            progress={null}
            error={null}
          />
        )
      }
    />
  );
};
