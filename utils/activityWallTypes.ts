import type {
  ActivityWallAllowedTypes,
  ActivityWallLayout,
  ActivityWallMode,
  ActivityWallSubmissionType,
} from '@/types';

export const isPhotoWall = (wall: {
  layout?: ActivityWallLayout;
  mode?: ActivityWallMode;
}): boolean =>
  wall.mode
    ? wall.mode === 'photo'
    : wall.layout !== undefined && wall.layout !== 'wordcloud';

export type WallPostType = Exclude<ActivityWallSubmissionType, 'word'>;

export const WALL_POST_TYPES: readonly WallPostType[] = [
  'text',
  'photo',
  'link',
  'file',
  'video',
];

export const wallTypeOn = (
  allowed: Partial<ActivityWallAllowedTypes> | undefined,
  type: WallPostType
): boolean =>
  type === 'text' ? allowed?.text !== false : allowed?.[type] === true;

export const teacherPostTypes = (
  session: { allowedTypes?: ActivityWallAllowedTypes },
  coTeacher: boolean
): ActivityWallAllowedTypes => {
  const allowed = session.allowedTypes;
  return {
    text: true,
    photo: !coTeacher && wallTypeOn(allowed, 'photo'),
    file: !coTeacher && wallTypeOn(allowed, 'file'),
    video: !coTeacher && wallTypeOn(allowed, 'video'),
    link: wallTypeOn(allowed, 'link'),
  };
};
