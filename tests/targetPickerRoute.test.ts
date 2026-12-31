import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  tourAnchorHealRoutes,
  tourAnchorRoutes,
} from '@/functions/src/shared/tour/tourAnchorRoutes';
import { canHeal } from '@/components/tours/tourSelfHeal';

const PLC_OPENER = 'plc-settings.target-picker-open';

function showing(...anchors: string[]) {
  document.body.innerHTML = '';
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
    new DOMRect(10, 10, 40, 40)
  );
  for (const ref of anchors) {
    const [id, type] = ref.split(':');
    const el = document.createElement('button');
    el.setAttribute('data-tour', id);
    if (type) el.setAttribute('data-tour-widget-type', type);
    document.body.append(el);
  }
}

describe('learning target picker route', () => {
  afterEach(() => vi.restoreAllMocks());

  it('routes a PLC picker step through the Learning Targets tab', () => {
    const route = tourAnchorRoutes('target-picker.apply').find(
      (r) => r.opener === PLC_OPENER
    );
    expect(route?.path).toEqual([
      'sidebar.open-menu',
      'sidebar.plcs',
      'plcs.open-plc:plcs',
      'plc-dashboard.section-tab:plc#targets',
      PLC_OPENER,
    ]);
    expect(route?.needs).toContain('plc');
    expect(route?.needs).not.toContain('widget-on-stage');
  });

  it('heals from one click, the opener of each mount', () => {
    const routes = tourAnchorHealRoutes('target-picker.apply');
    expect(routes.length).toBeGreaterThan(1);
    for (const route of routes) expect(route.path).toEqual([route.opener]);
  });

  it('offers to heal when a mount opener is on screen', () => {
    showing(PLC_OPENER);
    expect(canHeal('target-picker.apply', tourAnchorHealRoutes, {})).toBe(true);
  });

  it('leaves a repeated opener alone, since either could be the one meant', () => {
    showing('quiz-editor.targets-edit:quiz', 'quiz-editor.targets-edit:quiz');
    expect(canHeal('target-picker.apply', tourAnchorHealRoutes, {})).toBe(
      false
    );
  });

  it('never walks an editor picker step into a PLC', () => {
    showing('sidebar.open-menu', 'sidebar.plcs');
    expect(canHeal('target-picker.apply', tourAnchorHealRoutes, {})).toBe(
      false
    );
  });
});
