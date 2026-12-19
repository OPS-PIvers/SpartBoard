import { describe, it, expect } from 'vitest';
import { matchesUserBuilding } from '@/config/widgetGradeLevels';
import type { FeaturePermission, WidgetType } from '@/types';

const perm = (
  widgetType: WidgetType,
  gradeLevels?: FeaturePermission['gradeLevels']
): FeaturePermission => ({
  widgetType,
  accessLevel: 'public',
  betaUsers: [],
  enabled: true,
  gradeLevels,
});

describe('matchesUserBuilding', () => {
  it('returns true for any widget when userGradeLevels is empty', () => {
    expect(matchesUserBuilding('clock', [], [])).toBe(true);
    expect(matchesUserBuilding('qr', [], [perm('qr', [])])).toBe(true);
    expect(
      matchesUserBuilding('traffic', [], [perm('traffic', ['9-12'])])
    ).toBe(true);
  });

  it('falls back to the widget default when permission.gradeLevels is empty', () => {
    expect(matchesUserBuilding('clock', ['9-12'], [perm('clock', [])])).toBe(
      true
    );
    expect(
      matchesUserBuilding('traffic', ['9-12'], [perm('traffic', [])])
    ).toBe(false);
  });

  it('honors a non-empty admin override that intersects userGradeLevels', () => {
    expect(
      matchesUserBuilding('clock', ['9-12'], [perm('clock', ['9-12'])])
    ).toBe(true);
  });

  it('honors a non-empty admin override that does NOT intersect userGradeLevels', () => {
    expect(
      matchesUserBuilding('clock', ['9-12'], [perm('clock', ['k-2'])])
    ).toBe(false);
  });

  it('falls back to the widget default when no permission exists for the type', () => {
    expect(matchesUserBuilding('qr', ['9-12'], [])).toBe(true);
    expect(matchesUserBuilding('qr', ['k-2'], [])).toBe(false);
  });

  it('ignores permissions for unrelated widget types', () => {
    expect(
      matchesUserBuilding('clock', ['9-12'], [perm('traffic', ['k-2'])])
    ).toBe(true);
  });
});
