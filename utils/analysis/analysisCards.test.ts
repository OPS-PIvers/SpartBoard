import { describe, expect, it } from 'vitest';
import {
  ANALYSIS_CARD_IDS,
  DEFAULT_ANALYSIS_LAYOUT,
  moveCard,
  parseAnalysisLayout,
  toggleCard,
} from './analysisCards';

describe('analysisCards', () => {
  it('falls back to the default layout', () => {
    expect(parseAnalysisLayout(undefined)).toEqual(DEFAULT_ANALYSIS_LAYOUT);
    expect(parseAnalysisLayout('nope')).toEqual(DEFAULT_ANALYSIS_LAYOUT);
  });

  it('keeps a saved order and adds new cards at their default visibility', () => {
    const layout = parseAnalysisLayout({
      order: ['explore', 'heatmap', 'gone'],
      hidden: ['heatmap', 'gone'],
    });
    expect(layout.order.slice(0, 2)).toEqual(['explore', 'heatmap']);
    expect(layout.order).toHaveLength(ANALYSIS_CARD_IDS.length);
    expect(layout.hidden).toContain('heatmap');
    expect(layout.hidden).not.toContain('explore');
    expect(layout.hidden).toContain('missing');
    expect(layout.hidden).not.toContain('attention');
  });

  it('moves a card past its visible neighbour and toggles it', () => {
    const visible = DEFAULT_ANALYSIS_LAYOUT.order.filter(
      (id) => !DEFAULT_ANALYSIS_LAYOUT.hidden.includes(id)
    );
    const moved = moveCard(DEFAULT_ANALYSIS_LAYOUT, visible, 'attention', -1);
    expect(moved.order.indexOf('attention')).toBeLessThan(
      moved.order.indexOf('heatmap')
    );
    expect(toggleCard(moved, 'explore').hidden).not.toContain('explore');
    expect(toggleCard(moved, 'heatmap').hidden).toContain('heatmap');
  });
});
