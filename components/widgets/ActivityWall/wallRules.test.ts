import { describe, expect, it } from 'vitest';
import {
  mirrorSessionFromEntry,
  normalizeActivityWallLibraryEntry,
  normalizeActivityWallSession,
} from '@/utils/activityWallNormalize';
import type { ActivityWallIdentificationMode } from '@/types';
import { withWallRules } from './wallRules';

const stepAfterAssign = (
  saved: {
    showNames?: boolean;
    identificationMode?: ActivityWallIdentificationMode;
  },
  showNames: boolean
) =>
  normalizeActivityWallSession(
    's1',
    mirrorSessionFromEntry(
      withWallRules(
        normalizeActivityWallLibraryEntry('w1', { layout: 'wall', ...saved }),
        { moderationEnabled: false, showNames, studentsCanSeePosts: true }
      ),
      'u1'
    )
  ).identificationMode;

describe('withWallRules', () => {
  it.each([
    [{ showNames: false }, true, 'name'],
    [{ showNames: true }, false, 'anonymous'],
    [{ showNames: false, identificationMode: 'anonymous' }, true, 'name'],
    [{ showNames: true, identificationMode: 'name' }, false, 'anonymous'],
    [{ showNames: true, identificationMode: 'anonymous' }, true, 'name'],
    [{ identificationMode: 'pin' }, true, 'name'],
    [{ identificationMode: 'name-pin' }, false, 'anonymous'],
    [{ identificationMode: 'name-pin' }, true, 'name-pin'],
  ] as const)('%o assigned with names %s asks for %s', (saved, names, step) => {
    expect(stepAfterAssign(saved, names)).toBe(step);
  });
});
