import { describe, expect, it, vi } from 'vitest';
import { createStudentMode, isStudentPolicy } from './studentMode';

describe('isStudentPolicy', () => {
  it('is on only for audience "students"', () => {
    expect(isStudentPolicy({ audience: 'students' })).toBe(true);
    expect(isStudentPolicy({ audience: 'staff' })).toBe(false);
    expect(isStudentPolicy({ audience: 'Students' })).toBe(false);
    expect(isStudentPolicy({})).toBe(false);
    expect(isStudentPolicy(undefined)).toBe(false);
    expect(isStudentPolicy(null)).toBe(false);
  });
});

describe('createStudentMode', () => {
  it('reads the policy, applies the popup and redraws when the policy changes', async () => {
    let policy: unknown = { audience: 'students' };
    const applyUi = vi.fn(() => Promise.resolve());
    const mode = createStudentMode({
      readPolicy: () => Promise.resolve(policy),
      applyUi,
    });
    expect(mode.now()).toBe(false);
    await expect(mode.get()).resolves.toBe(true);
    expect(mode.now()).toBe(true);
    await mode.apply();
    expect(applyUi).toHaveBeenLastCalledWith(true);

    policy = {};
    await mode.changed();
    await expect(mode.get()).resolves.toBe(false);
    expect(mode.now()).toBe(false);
    expect(applyUi).toHaveBeenLastCalledWith(false);
  });

  it('keeps the newest read when a slow startup read lands last', async () => {
    let finishFirst: (v: unknown) => void = () => {};
    const reads = [
      new Promise<unknown>((r) => (finishFirst = r)),
      Promise.resolve({}),
    ];
    const mode = createStudentMode({
      readPolicy: () => reads.shift() ?? Promise.resolve({}),
      applyUi: () => Promise.resolve(),
    });
    const startup = mode.get();
    await mode.changed();
    finishFirst({ audience: 'students' });
    await startup;
    expect(mode.now()).toBe(false);
    await expect(mode.get()).resolves.toBe(false);
  });

  it('treats a failed policy read as a staff device', async () => {
    const applyUi = vi.fn(() => Promise.resolve());
    const mode = createStudentMode({
      readPolicy: () => Promise.reject(new Error('no managed storage')),
      applyUi,
    });
    await expect(mode.get()).resolves.toBe(false);
    await mode.apply();
    expect(applyUi).toHaveBeenCalledWith(false);
  });
});
