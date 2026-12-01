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

  it('takes play only as true', () => {
    expect(parseRecorderPageMessage({ ...fix, play: true })).toEqual({
      ...fix,
      play: true,
    });
    expect(parseRecorderPageMessage({ ...fix, play: false })).toBeNull();
    expect(parseRecorderPageMessage({ ...fix, play: 'yes' })).toBeNull();
  });

  it('takes keep only as true, and never with play', () => {
    expect(parseRecorderPageMessage({ ...fix, keep: true })).toEqual({
      ...fix,
      keep: true,
    });
    expect(parseRecorderPageMessage({ ...fix, keep: false })).toBeNull();
    expect(
      parseRecorderPageMessage({ ...fix, keep: true, play: true })
    ).toBeNull();
  });

  it('reads Start over from the bar', () => {
    expect(
      parseRecorderPortMessage({ type: 'recorder/restart', setId: 't1' })
    ).toEqual({ type: 'recorder/restart', setId: 't1' });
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

describe('recorder/record', () => {
  const record = {
    type: 'recorder/record',
    setId: 't1',
    url: 'https://example.com/course/1',
    n: 0,
  };

  it('reads a recording the editor asks for, from the start or after a step', () => {
    expect(parseRecorderPageMessage(record)).toEqual(record);
    expect(parseRecorderPageMessage({ ...record, n: 7 })).toEqual({
      ...record,
      n: 7,
    });
  });

  it.each([
    ['a page that is not https', { url: 'http://example.com/' }],
    ['a step number below 0', { n: -1 }],
    ['an extra field', { stepId: 's1' }],
  ])('refuses %s', (_name, change) => {
    expect(parseRecorderPageMessage({ ...record, ...change })).toBeNull();
  });

  it('reads how a recording ended', () => {
    const ended = {
      type: 'recorder/record-ended',
      setId: 't1',
      added: 3,
      failed: false,
    };
    expect(parseRecorderPortMessage(ended)).toEqual(ended);
    expect(parseRecorderPortMessage({ ...ended, added: -1 })).toBeNull();
    expect(parseRecorderPortMessage({ ...ended, failed: 'no' })).toBeNull();
  });
});
