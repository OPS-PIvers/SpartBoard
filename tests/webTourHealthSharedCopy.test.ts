import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { describe, expect, it } from 'vitest';
import { writeGenerated } from './helpers/writeGenerated';
import { MAX_HEALTH_STEPS } from '@/components/tours/web/webTourHealthRule';
import { MAX_STEPS } from '@/functions/src/webTourListing';

const SOURCE = resolve(
  process.cwd(),
  'components/tours/web/webTourHealthRule.ts'
);
const FILE = resolve(process.cwd(), 'functions/src/webTourHealthRule.gen.ts');

const generated = () =>
  [
    '// Generated from components/tours/web/webTourHealthRule.ts by tests/webTourHealthSharedCopy.test.ts; rerun it with UPDATE_WEB_TOUR_HEALTH_COPY=1.',
    readFileSync(SOURCE, 'utf8'),
  ].join('\n');

describe('functions copy of the web tour health rule', () => {
  it('matches the app (UPDATE_WEB_TOUR_HEALTH_COPY=1 rewrites it)', async () => {
    const text = generated();
    if (process.env.UPDATE_WEB_TOUR_HEALTH_COPY) {
      await writeGenerated(FILE, text);
      return;
    }
    const config = await resolveConfig(FILE);
    const expected = await format(text, { ...config, filepath: FILE });
    expect(readFileSync(FILE, 'utf8')).toBe(expected);
  });

  it('has no imports, so functions/ and the backfill script can load it', () => {
    expect(readFileSync(SOURCE, 'utf8')).not.toMatch(/^import /m);
  });

  it('keeps as many steps as a tour can have', () => {
    expect(MAX_HEALTH_STEPS).toBe(MAX_STEPS);
  });
});
