import { expect, it } from 'vitest';
import { MAX_HEALTH_STEPS } from '@/functions/src/shared/tour/webTourHealthRule';
import { MAX_STEPS } from '@/functions/src/webTourListing';

it('web tour health keeps as many steps as a tour can have', () => {
  expect(MAX_HEALTH_STEPS).toBe(MAX_STEPS);
});
