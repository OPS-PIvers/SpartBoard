import { describe, expect, it } from 'vitest';
import {
  parseRecorderPageMessage,
  parseRecorderPortMessage,
} from './recorderProtocol';

const fix = {
  type: 'recorder/fix',
  setId: 't1',
  stepId: 's2',
  url: 'https://example.com/course/1',
  n: 12,
  retake: false,
};

describe('recorder/fix', () => {
  it('reads a fix the editor asks for', () => {
    expect(parseRecorderPageMessage(fix)).toEqual(fix);
  });

  it.each([
    ['a page that is not https', { url: 'http://example.com/' }],
    ['a script address', { url: 'javascript:alert(1)' }],
    ['a step number below 1', { n: 0 }],
    ['a step number that is not whole', { n: 1.5 }],
    ['a retake that is not yes or no', { retake: 'yes' }],
    ['a bad step id', { stepId: 'a/b' }],
    ['an extra field', { tabId: 3 }],
  ])('refuses %s', (_name, change) => {
    expect(parseRecorderPageMessage({ ...fix, ...change })).toBeNull();
  });

  it('reads how a fix ended, and nothing else under that name', () => {
    const ended = {
      type: 'recorder/fix-ended',
      setId: 't1',
      stepId: 's2',
      why: 'cancelled',
    };
    expect(parseRecorderPortMessage(ended)).toEqual(ended);
    expect(parseRecorderPortMessage({ ...ended, why: 'done' })).toBeNull();
    expect(parseRecorderPortMessage({ ...ended, extra: 1 })).toBeNull();
  });
});
