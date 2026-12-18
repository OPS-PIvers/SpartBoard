import { describe, it, expect } from 'vitest';
import { resolveNextTarget, shouldGateToSso } from './studentJoinRouting';

describe('resolveNextTarget', () => {
  it("allows a Course's Class page link and nothing deeper", () => {
    expect(resolveNextTarget('/my-assignments/course/Ab_9-x')).toBe(
      '/my-assignments/course/Ab_9-x'
    );
    expect(resolveNextTarget('/my-assignments/course/a/b')).toBeNull();
    expect(resolveNextTarget('/my-assignments/c1')).toBeNull();
    expect(resolveNextTarget('//evil.com/my-assignments/course/x')).toBeNull();
  });

  it('allows a Video Activity page and rejects other /activity paths', () => {
    expect(resolveNextTarget('/activity/abc-123')).toBe('/activity/abc-123');
    expect(resolveNextTarget('/activity/abc/extra')).toBeNull();
    expect(resolveNextTarget('/guided-learning/gl-1')).toBe(
      '/guided-learning/gl-1'
    );
    expect(resolveNextTarget('/guided-learning/a/b')).toBeNull();
    expect(resolveNextTarget('/activity')).toBeNull();
  });

  it('returns null for empty / missing input', () => {
    expect(resolveNextTarget(null)).toBeNull();
    expect(resolveNextTarget('')).toBeNull();
  });

  it('allows the whitelisted /quiz and /join routes (with query preserved)', () => {
    expect(resolveNextTarget('/quiz?code=ABC123')).toBe('/quiz?code=ABC123');
    expect(resolveNextTarget('/join?code=XYZ')).toBe('/join?code=XYZ');
    expect(resolveNextTarget('/quiz')).toBe('/quiz');
  });

  it('rejects protocol-relative URLs (open-redirect vector)', () => {
    expect(resolveNextTarget('//evil.com')).toBeNull();
    expect(resolveNextTarget('//evil.com/quiz')).toBeNull();
  });

  it('rejects absolute URLs to another origin', () => {
    expect(resolveNextTarget('https://evil.com/quiz')).toBeNull();
    expect(resolveNextTarget('http://evil.com')).toBeNull();
  });

  it('rejects backslash tricks some engines normalise to /', () => {
    expect(resolveNextTarget('/\\evil.com')).toBeNull();
    expect(resolveNextTarget('/quiz\\@evil.com')).toBeNull();
  });

  it('rejects non-whitelisted internal paths', () => {
    expect(resolveNextTarget('/my-assignments')).toBeNull();
    expect(resolveNextTarget('/admin')).toBeNull();
    // Prefix look-alikes must not slip through — the path must match exactly.
    expect(resolveNextTarget('/quizzes')).toBeNull();
    expect(resolveNextTarget('/quiz/../admin')).toBeNull();
  });

  it('allows an Activity Wall submission page but not the public gallery', () => {
    expect(resolveNextTarget('/activity-wall/teacher-1_activity-1')).toBe(
      '/activity-wall/teacher-1_activity-1'
    );
    expect(resolveNextTarget('/activity-wall/gallery')).toBeNull();
    expect(resolveNextTarget('/activity-wall/gallery/share-1')).toBeNull();
    expect(resolveNextTarget('/activity-wall')).toBeNull();
  });

  it('allows a Flashcards assignment page only', () => {
    expect(resolveNextTarget('/flashcards/a/assignment-1')).toBe(
      '/flashcards/a/assignment-1'
    );
    expect(resolveNextTarget('/flashcards/share-1')).toBeNull();
    expect(resolveNextTarget('/flashcards/a/../admin')).toBeNull();
  });

  it('allows a Writing assignment page only', () => {
    expect(resolveNextTarget('/writing/2f0c-a1')).toBe('/writing/2f0c-a1');
    expect(resolveNextTarget('/writing/../admin')).toBeNull();
    expect(resolveNextTarget('/writing')).toBeNull();
  });
});

describe('shouldGateToSso', () => {
  const base = {
    flagEnabled: true,
    isStudentRole: false,
    embedded: false,
    hasCode: true,
    classIds: ['F33EC569'],
  };

  it('gates when every condition is met', () => {
    expect(shouldGateToSso(base)).toBe(true);
  });

  it('does not gate when the flag is off', () => {
    expect(shouldGateToSso({ ...base, flagEnabled: false })).toBe(false);
  });

  it('does not gate an already-SSO student (they auto-join)', () => {
    expect(shouldGateToSso({ ...base, isStudentRole: true })).toBe(false);
  });

  it('does not gate inside the Classroom add-on iframe', () => {
    expect(shouldGateToSso({ ...base, embedded: true })).toBe(false);
  });

  it('does not gate without a join code', () => {
    expect(shouldGateToSso({ ...base, hasCode: false })).toBe(false);
  });

  it('does not gate a PIN-only session (no classIds)', () => {
    expect(shouldGateToSso({ ...base, classIds: [] })).toBe(false);
    expect(shouldGateToSso({ ...base, classIds: undefined })).toBe(false);
  });
});
