import { describe, expect, it } from 'vitest';
import * as client from '@/config/districtPackages';
import * as server from '@/functions/src/districtPackages';
import { FEATURE_DEFAULTS } from '@/config/featureDefaults';

const basic = { plan: 'basic', aiAddOn: false } as const;
const live = { plan: 'expanded', aiAddOn: false } as const;
const liveAi = { plan: 'expanded', aiAddOn: true } as const;
const full = { plan: 'full', aiAddOn: false } as const;
const fullAi = { plan: 'full', aiAddOn: true } as const;

describe('district packages', () => {
  it('the functions mirror has the same tables', () => {
    expect(server.WIDGET_PACKAGES).toEqual(client.WIDGET_PACKAGES);
    expect(server.FEATURE_PACKAGES).toEqual(client.FEATURE_PACKAGES);
    expect(server.OPERATOR_ORG_ID).toBe(client.OPERATOR_ORG_ID);
  });

  it('places every feature flag', () => {
    expect(Object.keys(client.FEATURE_PACKAGES).sort()).toEqual(
      Object.keys(FEATURE_DEFAULTS).sort()
    );
  });

  it('never limits Orono or a user outside a district', () => {
    for (const id of Object.keys(client.WIDGET_PACKAGES))
      expect(client.packageAllowsWidget(null, id)).toBe(true);
    for (const id of Object.keys(client.FEATURE_PACKAGES))
      expect(client.packageAllowsFeature(null, id)).toBe(true);
  });

  it('opens each package on top of the one before', () => {
    expect(client.packageAllowsWidget(basic, 'clock')).toBe(true);
    expect(client.packageAllowsWidget(basic, 'quiz')).toBe(false);
    expect(client.packageAllowsWidget(live, 'quiz')).toBe(true);
    expect(client.packageAllowsWidget(live, 'writing')).toBe(false);
    expect(client.packageAllowsWidget(full, 'writing')).toBe(true);
    expect(client.packageAllowsFeature(full, 'gradebook')).toBe(true);
    expect(client.packageAllowsFeature(live, 'gradebook')).toBe(false);
  });

  it('keeps Orono-only widgets and features off for every other district', () => {
    for (const pkg of [basic, live, full, fullAi]) {
      expect(client.packageAllowsWidget(pkg, 'lunchCount')).toBe(false);
      expect(client.packageAllowsWidget(pkg, 'calendar')).toBe(false);
      expect(client.packageAllowsFeature(pkg, 'support-staff')).toBe(false);
      expect(client.packageAllowsFeature(pkg, 'google-classroom')).toBe(false);
    }
  });

  it('needs the AI add-on and at least Live class for AI', () => {
    expect(client.packageAllows(basic, 'ai')).toBe(false);
    expect(client.packageAllows({ plan: 'basic', aiAddOn: true }, 'ai')).toBe(
      false
    );
    expect(client.packageAllows(live, 'ai')).toBe(false);
    expect(client.packageAllows(liveAi, 'ai')).toBe(true);
    expect(client.packageAllows(liveAi, 'ai-full')).toBe(false);
    expect(client.packageAllows(fullAi, 'ai-full')).toBe(true);
    expect(client.packageAllowsFeature(liveAi, 'quiz')).toBe(true);
    expect(client.packageAllowsFeature(live, 'quiz')).toBe(false);
  });

  it('treats an unknown id as Full only', () => {
    expect(client.packageAllowsWidget(live, 'not-a-widget')).toBe(false);
    expect(client.packageAllowsWidget(full, 'not-a-widget')).toBe(true);
  });

  it('reads a district doc and falls back to the smallest package', () => {
    expect(client.packageFromOrgDoc({ plan: 'full', aiEnabled: true })).toEqual(
      fullAi
    );
    expect(
      client.packageFromOrgDoc({ plan: 'gold', aiEnabled: 'yes' })
    ).toEqual(basic);
    expect(client.packageFromOrgDoc(null)).toEqual(basic);
  });
});
