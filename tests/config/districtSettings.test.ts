import { describe, expect, it } from 'vitest';
import * as client from '@/config/districtSettings';
import * as server from '@/functions/src/districtSettings';
import {
  WIDGET_PACKAGES,
  FEATURE_PACKAGES,
} from '@/functions/src/shared/districtPackages';

describe('district settings', () => {
  it('the functions mirror agrees on paths, the flag and every switchable id', () => {
    expect(server.DISTRICT_SETTINGS_COLLECTION).toBe(
      client.DISTRICT_SETTINGS_COLLECTION
    );
    expect(server.DISTRICT_SETTINGS_DOC).toBe(client.DISTRICT_SETTINGS_DOC);
    expect(server.DISTRICT_SETTINGS_FEATURE).toBe(
      client.DISTRICT_SETTINGS_FEATURE
    );
    for (const id of Object.keys(WIDGET_PACKAGES))
      expect(server.isDistrictSwitchable('widget', id)).toBe(
        client.isDistrictSwitchable('widget', id)
      );
    for (const id of Object.keys(FEATURE_PACKAGES))
      expect(server.isDistrictSwitchable('feature', id)).toBe(
        client.isDistrictSwitchable('feature', id)
      );
  });

  it('never lets a district switch off Orono-only items or its own District page', () => {
    expect(client.isDistrictSwitchable('widget', 'lunchCount')).toBe(false);
    expect(client.isDistrictSwitchable('feature', 'support-staff')).toBe(false);
    expect(client.isDistrictSwitchable('feature', 'district-admins')).toBe(
      false
    );
    expect(
      client.isDistrictSwitchable('feature', 'share-content-safeguards')
    ).toBe(false);
    expect(client.isDistrictSwitchable('feature', 'org-admin-writes')).toBe(
      false
    );
    expect(server.LOCKED_FEATURES).toEqual(client.LOCKED_FEATURES);
    expect(client.isDistrictSwitchable('widget', 'clock')).toBe(true);
    expect(client.isDistrictSwitchable('widget', 'toString')).toBe(false);
  });

  it('null lists (Orono, no district) never limit anything', () => {
    expect(client.districtAllowsWidget(null, 'clock')).toBe(true);
    expect(client.districtAllowsFeature(null, 'magic-layout')).toBe(true);
  });

  it('reads stored lists and ignores junk', () => {
    const lists = client.offListsFromDoc({
      widgetsOff: ['clock', 3],
      featuresOff: ['magic-layout', 'district-admins'],
    });
    expect(client.districtAllowsWidget(lists, 'clock')).toBe(false);
    expect(client.districtAllowsWidget(lists, 'dice')).toBe(true);
    expect(client.districtAllowsFeature(lists, 'magic-layout')).toBe(false);
    expect(client.districtAllowsFeature(lists, 'district-admins')).toBe(true);
    expect(client.offListsFromDoc('nope').widgetsOff.size).toBe(0);
  });
});
