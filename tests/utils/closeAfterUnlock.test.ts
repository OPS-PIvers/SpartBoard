import { describe, expect, it } from 'vitest';
import { closeWithPass } from '@/utils/periodAccess';
import { needsLetInToResume } from '@/utils/perClassConversion';

const NOW = 1_700_000_000_000;
const HOUR = 3_600_000;
const row = (closeAt: number | null, state = 'open' as const) => ({
  state,
  openAt: null,
  closeAt,
  bellPeriodId: null,
  verified: true,
  label: 'P1',
});

describe('closeWithPass', () => {
  it('moves a past close to a pass that runs later', () => {
    const s = { studentAccess: { u: NOW + HOUR } };
    expect(closeWithPass(s, 'u', NOW - HOUR)).toBe(NOW + HOUR);
  });
  it('keeps the close without a pass, for another student, or with no close', () => {
    const s = { studentAccess: { other: NOW + HOUR } };
    expect(closeWithPass(s, 'u', NOW - HOUR)).toBe(NOW - HOUR);
    expect(
      closeWithPass({ studentAccess: { u: NOW + HOUR } }, 'u', undefined)
    ).toBe(undefined);
    expect(closeWithPass(s, null, NOW - HOUR)).toBe(NOW - HOUR);
  });
  it('keeps a later close over an earlier pass', () => {
    const s = { studentAccess: { u: NOW } };
    expect(closeWithPass(s, 'u', NOW + HOUR)).toBe(NOW + HOUR);
  });
  it("uses the student's own pass on a per-student run", () => {
    const s = { studentTimes: true, studentAccess: { u: NOW } };
    expect(closeWithPass(s, 'u', NOW + HOUR)).toBe(NOW);
    expect(closeWithPass({ studentTimes: true }, 'u', NOW + HOUR)).toBe(
      NOW + HOUR
    );
  });
});

describe('needsLetInToResume', () => {
  it('is true once the class row closed', () => {
    const s = { status: 'active', periodAccess: { c: row(NOW - HOUR) } };
    expect(needsLetInToResume(s, 'c', 'u', NOW)).toBe(true);
  });
  it('is true once the quiz itself closed, even with an open row', () => {
    const s = {
      status: 'active',
      closeAt: NOW - HOUR,
      periodAccess: { c: row(null) },
    };
    expect(needsLetInToResume(s, 'c', 'u', NOW)).toBe(true);
  });
  it('is true past a Manual due that locks classes', () => {
    const s = {
      status: 'active',
      dueLocks: true,
      dueAt: NOW - HOUR,
      periodAccess: { c: row(null) },
    };
    expect(needsLetInToResume(s, 'c', 'u', NOW)).toBe(true);
  });
  it('is false while the class is open and nothing closed', () => {
    const s = {
      status: 'active',
      closeAt: NOW + HOUR,
      periodAccess: { c: row(NOW + HOUR) },
    };
    expect(needsLetInToResume(s, 'c', 'u', NOW)).toBe(false);
  });
});
