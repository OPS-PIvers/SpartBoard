import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { createRequire } from 'module';
import { join } from 'path';

type HeaderRule = {
  source: string;
  headers: { key: string; value: string }[];
};

const repoRoot = join(__dirname, '..');
const firebaseJson = JSON.parse(
  readFileSync(join(repoRoot, 'firebase.json'), 'utf-8')
) as { hosting: { headers: HeaderRule[] } };
const rules = firebaseJson.hosting.headers;

// Hosting's own glob matcher, from the superstatic package firebase-tools serves with.
const requireFromTools = createRequire(
  createRequire(join(repoRoot, 'package.json')).resolve(
    'firebase-tools/package.json'
  )
);
const patterns = createRequire(
  requireFromTools.resolve('superstatic/package.json')
)('./lib/utils/patterns.js') as {
  configMatcher: (path: string, config: { source: string }) => boolean;
};

// Every matching rule applies in file order and a later rule replaces the same key, as on the live site.
const headersFor = (path: string): Map<string, string> => {
  const out = new Map<string, string>();
  for (const rule of rules) {
    if (!patterns.configMatcher(path, rule)) continue;
    for (const h of rule.headers) out.set(h.key.toLowerCase(), h.value);
  }
  return out;
};

const frameAncestors = (path: string): string | undefined =>
  headersFor(path)
    .get('content-security-policy')
    ?.split(';')
    .map((d) => d.trim())
    .find((d) => d.startsWith('frame-ancestors'));

const REPORT_ONLY =
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: https://accounts.google.com https://apis.google.com https://www.gstatic.com https://www.youtube.com https://s.ytimg.com https://sdk.scdn.co https://cdn.tailwindcss.com; worker-src 'self' blob:";

describe('hosting framing policy', () => {
  it.each([
    '/',
    '/index.html',
    '/connect',
    '/plc-invite/abc',
    '/invite/abc',
    '/remote',
    '/plc',
    '/subs',
    '/join',
    '/quiz',
    '/flashcards',
    '/flashcards/a/assignment-1',
    '/family/share-1',
    '/activity-wall/gallery/share-1',
    '/oauth/authorize',
    '/some/unknown/route',
  ])('%s can be framed only by the app itself', (path) => {
    expect(frameAncestors(path)).toBe("frame-ancestors 'self'");
  });

  it('keeps the Classroom add-on policy on its routes', () => {
    for (const path of [
      '/classroom-addon/teacher',
      '/classroom-addon/student',
    ]) {
      expect(frameAncestors(path)).toBe(
        "frame-ancestors 'self' https://classroom.google.com https://*.google.com https://*.googleusercontent.com"
      );
    }
  });

  it('keeps the Schoology policy on the LTI routes', () => {
    for (const path of ['/lti/teacher', '/lti/student', '/lti/launch']) {
      expect(frameAncestors(path)).toBe(
        "frame-ancestors 'self' https://*.schoology.com https://app.schoology.com"
      );
    }
  });

  it('keeps the LMS policy on video activity routes', () => {
    expect(frameAncestors('/activity/session-1')).toBe(
      "frame-ancestors 'self' https://*.instructure.com https://*.schoology.com https://classroom.google.com"
    );
  });

  it('leaves the pages made to be embedded anywhere open to framing', () => {
    expect(frameAncestors('/flashcards/share-1')).toBe('frame-ancestors *');
    expect(frameAncestors('/tour-steps/token-1')).toBe('frame-ancestors *');
  });

  it('keeps the report-only script policy on every page', () => {
    for (const path of [
      '/',
      '/classroom-addon/teacher',
      '/lti/teacher',
      '/activity/x',
      '/flashcards/share-1',
      '/tour-steps/t',
    ]) {
      expect(headersFor(path).get('content-security-policy-report-only')).toBe(
        REPORT_ONLY
      );
    }
  });
});
