import { describe, it, expect } from 'vitest';
import type { FeaturePermission } from '@/types';
import { permissionIdentityFields } from './featurePermissionRecord';
import { resolveWidgetAccess, type WidgetAccessContext } from './widgetAccess';

const teacher = (
  userTier: WidgetAccessContext['userTier']
): WidgetAccessContext => ({
  isAdmin: false,
  email: 'ann@school.org',
  isBetaUser: () => false,
  userTier,
  selectedBuildings: [],
});

describe('permissionIdentityFields', () => {
  it.each(['calendar', 'specialist-schedule', 'writing'] as const)(
    'gives %s the same access as having no record',
    (widgetType) => {
      const record = permissionIdentityFields(
        widgetType,
        undefined
      ) as FeaturePermission;
      expect(record.widgetType).toBe(widgetType);
      for (const tier of ['free', 'org', 'internal'] as const) {
        expect(resolveWidgetAccess(widgetType, record, teacher(tier))).toBe(
          resolveWidgetAccess(widgetType, undefined, teacher(tier))
        );
      }
    }
  );

  it('leaves a complete record alone', () => {
    expect(
      permissionIdentityFields('calendar', {
        widgetType: 'calendar',
        accessLevel: 'beta',
        betaUsers: ['ann@school.org'],
        enabled: false,
      })
    ).toEqual({});
  });

  it('keeps access fields already on a record that has no widgetType', () => {
    expect(
      permissionIdentityFields('specialist-schedule', {
        accessLevel: 'admin',
        enabled: false,
      })
    ).toEqual({
      widgetType: 'specialist-schedule',
      accessLevel: 'admin',
      betaUsers: [],
      enabled: false,
    });
  });
});
