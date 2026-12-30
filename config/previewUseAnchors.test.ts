import { describe, expect, it } from 'vitest';
import { FEATURE_DEFAULTS } from './featureDefaults';
import {
  PREVIEW_USE_ANCHORS,
  anchorMatches,
  previewsUsedByAnchor,
} from './previewUseAnchors';
import { TOUR_ANCHORS } from './tourAnchors';
import type { GlobalFeature } from '@/types';

const anchors = Object.keys(TOUR_ANCHORS);

describe('previewUseAnchors', () => {
  it.each(Object.entries(PREVIEW_USE_ANCHORS))(
    '%s maps to controls that exist',
    (id, patterns) => {
      expect(FEATURE_DEFAULTS[id as GlobalFeature]).toBeDefined();
      patterns.forEach((pattern) => {
        expect(
          anchors.some((anchor) => anchorMatches(pattern, anchor)),
          pattern
        ).toBe(true);
      });
    }
  );

  it('matches exact ids and prefixes', () => {
    expect(previewsUsedByAnchor('embed.reload')).toEqual(['embed-reload']);
    expect(previewsUsedByAnchor('quiz-grading.markup-pin')).toEqual([
      'paper-image-markup',
    ]);
    expect(previewsUsedByAnchor('embed.reload-other')).toEqual([]);
  });
});
