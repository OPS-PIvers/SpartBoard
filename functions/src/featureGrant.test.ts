/* eslint-disable @typescript-eslint/no-explicit-any -- in-memory store rows. */
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeFirestore } from './writingTestFakes';
import { isGlobalFeatureGranted, isWidgetGranted } from './featureGrant';
import { WIDGET_CONFIG_RUNTIME } from './mcp/widgetConfigRuntime.gen';

const store = new Map<string, any>();
const db = fakeFirestore(store);
const granted = (type: string, email = 't@orono.k12.mn.us') =>
  isWidgetGranted(db, type, email, 't1');

beforeEach(() => store.clear());

describe('isWidgetGranted with no permission doc', () => {
  it('follows the generated WIDGET_DEFAULT_ACCESS_LEVEL mirror', async () => {
    expect(WIDGET_CONFIG_RUNTIME.accessLevels.writing).toBe('admin');
    await expect(granted('writing')).resolves.toBe(false);
    await expect(granted('clock')).resolves.toBe(true);
  });

  it('lets an admin through an admin-first default', async () => {
    store.set('admins/t@orono.k12.mn.us', {});
    await expect(granted('writing')).resolves.toBe(true);
  });

  it('SECURITY: refuses a deactivated admin an admin-first default', async () => {
    store.set('admins/t@orono.k12.mn.us', {});
    store.set('organizations/orono/members/t@orono.k12.mn.us', {
      status: 'deactivated',
    });
    await expect(granted('writing')).resolves.toBe(false);
  });
});

describe('isWidgetGranted with a permission doc', () => {
  it('ignores dock defaults that are off for every teacher building', async () => {
    store.set('feature_permissions/writing', {
      enabled: true,
      accessLevel: 'public',
      config: { dockDefaults: { b1: false } },
    });
    store.set('users/t1/userProfile/profile', { selectedBuildings: ['b1'] });
    await expect(granted('writing')).resolves.toBe(true);
  });

  it('limits a widget to its buildings', async () => {
    store.set('feature_permissions/writing', {
      enabled: true,
      accessLevel: 'public',
      buildings: ['orono-high-school'],
    });
    store.set('users/t1/userProfile/profile', {
      selectedBuildings: ['schumann'],
    });
    await expect(granted('writing')).resolves.toBe(false);
    store.set('users/t1/userProfile/profile', {
      selectedBuildings: ['schumann', 'high'],
    });
    await expect(granted('writing')).resolves.toBe(true);
    store.set('admins/t@orono.k12.mn.us', {});
    store.set('users/t1/userProfile/profile', {
      selectedBuildings: ['schumann'],
    });
    await expect(granted('writing')).resolves.toBe(true);
  });

  it('honours disabled and beta switches', async () => {
    store.set('feature_permissions/writing', {
      enabled: true,
      accessLevel: 'beta',
      betaUsers: ['T@orono.k12.mn.us'],
    });
    await expect(granted('writing')).resolves.toBe(true);
    store.set('feature_permissions/writing', {
      enabled: false,
      accessLevel: 'public',
    });
    store.set('admins/t@orono.k12.mn.us', {});
    await expect(granted('writing')).resolves.toBe(false);
  });
});

describe('isGlobalFeatureGranted for an admin', () => {
  const grantedFeature = () =>
    isGlobalFeatureGranted(db, 'some-admin-flag', 't@orono.k12.mn.us', 't1');

  it('SECURITY: lets a live admin through an admin-level flag but not a deactivated one', async () => {
    store.set('global_permissions/some-admin-flag', {
      enabled: true,
      accessLevel: 'admin',
    });
    store.set('admins/t@orono.k12.mn.us', {});
    await expect(grantedFeature()).resolves.toBe(true);
    store.set('organizations/orono/members/t@orono.k12.mn.us', {
      status: 'deactivated',
    });
    await expect(grantedFeature()).resolves.toBe(false);
  });
});

describe('isGlobalFeatureGranted with a rollout percent', () => {
  // Buckets for personal-spotify: teacher1 is 10, teacher0 is 44.
  const grantedTo = (email: string) =>
    isGlobalFeatureGranted(db, 'personal-spotify', email, 't1');

  it('matches the client bucket and keeps Beta Users in', async () => {
    store.set('global_permissions/personal-spotify', {
      featureId: 'personal-spotify',
      enabled: true,
      accessLevel: 'public',
      rolloutPercent: 25,
      betaUsers: [],
    });
    await expect(grantedTo('teacher1@example.com')).resolves.toBe(true);
    await expect(grantedTo('teacher0@example.com')).resolves.toBe(false);
    store.set('global_permissions/personal-spotify', {
      featureId: 'personal-spotify',
      enabled: true,
      accessLevel: 'public',
      rolloutPercent: 25,
      betaUsers: ['teacher0@example.com'],
    });
    await expect(grantedTo('teacher0@example.com')).resolves.toBe(true);
  });

  it('opens to everyone at 100', async () => {
    store.set('global_permissions/personal-spotify', {
      enabled: true,
      accessLevel: 'public',
      rolloutPercent: 100,
    });
    await expect(grantedTo('teacher0@example.com')).resolves.toBe(true);
  });
});
