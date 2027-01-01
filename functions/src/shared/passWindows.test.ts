import { describe, expect, it } from 'vitest';
import { letInRecord, workedAfterPass } from './passWindows';

describe('letInRecord', () => {
  const running = {
    studentAccess: { u: 500 },
    studentLetIn: { u: { at: 100, until: 500 } },
  };

  it('keeps the start of a Let in that is still running', () => {
    expect(letInRecord(running, 'u', 900, 300)).toEqual({
      at: 100,
      until: 900,
    });
  });

  it('starts now after one that is over, was replaced or never was', () => {
    const now = { at: 600, until: 900 };
    expect(letInRecord(running, 'u', 900, 600)).toEqual(now);
    expect(
      letInRecord({ ...running, studentAccess: { u: 800 } }, 'u', 900, 600)
    ).toEqual(now);
    expect(letInRecord(undefined, 'u', 900, 600)).toEqual(now);
  });

  it('gives a pass with no start a time worked once it ends', () => {
    const session = {
      studentAccess: { u: 900 },
      studentLetIn: { u: letInRecord(undefined, 'u', 900, 600) },
    };
    expect(workedAfterPass(session, 'u', 700)).toEqual([
      { from: 600, to: 700 },
    ]);
  });
});
