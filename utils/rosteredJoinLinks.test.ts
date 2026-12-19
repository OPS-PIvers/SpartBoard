import { describe, expect, it } from 'vitest';
import {
  buildGuidedLearningSignInLink,
  buildQuizSignInLink,
  buildVideoActivitySignInLink,
} from './rosteredJoinLinks';
import { resolveNextTarget } from './studentJoinRouting';

const origin = 'https://spartboard.web.app';
const nextOf = (link: string): string | null => {
  const url = new URL(link);
  expect(url.origin).toBe(origin);
  expect(url.pathname).toBe('/student/login');
  return url.searchParams.get('next');
};

describe('rosteredJoinLinks', () => {
  it('quiz link resolves to /quiz with the code', () => {
    const next = nextOf(buildQuizSignInLink(origin, 'AB12'));
    expect(next).toBe('/quiz?code=AB12');
    expect(resolveNextTarget(next)).toBe(next);
  });

  it('video activity link resolves to /activity/{id}', () => {
    const next = nextOf(buildVideoActivitySignInLink(origin, 'sess_1-a'));
    expect(next).toBe('/activity/sess_1-a');
    expect(resolveNextTarget(next)).toBe(next);
  });

  it('guided learning link resolves to /guided-learning/{id}', () => {
    const next = nextOf(buildGuidedLearningSignInLink(origin, 'gl-9'));
    expect(next).toBe('/guided-learning/gl-9');
    expect(resolveNextTarget(next)).toBe(next);
  });

  it('encodes unsafe input so it cannot change the target route', () => {
    const next = nextOf(buildQuizSignInLink(origin, 'a&b=c'));
    expect(next).toBe('/quiz?code=a%26b%3Dc');
    expect(resolveNextTarget(next)).toBe(next);
  });

  it('rejects an id containing a slash', () => {
    const video = nextOf(buildVideoActivitySignInLink(origin, 'a/b'));
    const guided = nextOf(buildGuidedLearningSignInLink(origin, 'a/b'));
    expect(resolveNextTarget(video)).toBeNull();
    expect(resolveNextTarget(guided)).toBeNull();
  });
});
