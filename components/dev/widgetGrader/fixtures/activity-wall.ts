import { HARNESS_UID, defineFixtures, userPath } from './types';
import {
  WALL_SAMPLE_FOLDERS,
  STRESS_WALLS,
  TYPICAL_WALLS,
  type SampleWall,
} from './activityWallSamples';

const wallDocs = (
  walls: readonly SampleWall[]
): Record<string, Record<string, unknown>> =>
  Object.fromEntries(
    walls.flatMap(({ entry, posts }): [string, Record<string, unknown>][] => [
      [userPath(`activity_wall_activities/${entry.id}`), { ...entry }],
      ...posts.map((p): [string, Record<string, unknown>] => [
        `activity_wall_sessions/${HARNESS_UID}_${entry.id}/submissions/${p.id}`,
        { ...p },
      ]),
    ])
  );

const folderDocs = Object.fromEntries(
  WALL_SAMPLE_FOLDERS.map((f) => [
    userPath(`activity_wall_folders/${f.id}`),
    { ...f },
  ])
);

export const activityWallFixtures = defineFixtures<'activity-wall'>({
  empty: { config: { activities: [], activeActivityId: null } },
  typical: {
    firestoreDocs: { ...wallDocs(TYPICAL_WALLS), ...folderDocs },
    config: { activeActivityId: TYPICAL_WALLS[0].entry.id },
  },
  stress: {
    firestoreDocs: { ...wallDocs(STRESS_WALLS), ...folderDocs },
    config: {
      activeActivityId: STRESS_WALLS[STRESS_WALLS.length - 1].entry.id,
      imageSize: 'large',
    },
  },
});
