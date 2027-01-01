import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BloomsDetailWidget } from './DetailWidget';
import { useDashboard } from '@/context/useDashboard';
import { useAuth } from '@/context/useAuth';
import type { BloomsTaxonomyBuildingConfig, WidgetData } from '@/types';
import { CATEGORY_LABELS, CONTENT_CATEGORIES } from './constants';

vi.mock('@/context/useDashboard', () => ({ useDashboard: vi.fn() }));
vi.mock('@/context/useAuth', () => ({ useAuth: vi.fn() }));
vi.mock('@/hooks/useWidgetBuildingId', () => ({
  useWidgetBuildingId: () => 'schumann',
}));

const parent = {
  id: 'parent',
  type: 'blooms-taxonomy',
  config: { enabledCategories: ['questionStems'] },
} as unknown as WidgetData;

const detail = {
  id: 'detail',
  type: 'blooms-detail',
  config: { parentWidgetId: 'parent', level: 'remember' },
} as unknown as WidgetData;

const useBuildingDefaults = (defaults: BloomsTaxonomyBuildingConfig) => {
  vi.mocked(useAuth).mockReturnValue({
    canAccessFeature: () => false,
    featurePermissions: [
      {
        widgetType: 'blooms-taxonomy',
        config: { buildingDefaults: { schumann: defaults } },
      },
    ],
  } as unknown as ReturnType<typeof useAuth>);
};

const shownCategories = () =>
  CONTENT_CATEGORIES.filter((category) =>
    screen.queryByRole('button', { name: CATEGORY_LABELS[category] })
  );

describe('BloomsDetailWidget categories', () => {
  beforeEach(() => {
    vi.mocked(useDashboard).mockReturnValue({
      activeDashboard: { widgets: [parent, detail] },
    } as unknown as ReturnType<typeof useDashboard>);
  });

  it('shows every category on a board that still holds the old per-widget setting', () => {
    useBuildingDefaults({});
    render(<BloomsDetailWidget widget={detail} />);
    expect(shownCategories()).toEqual([...CONTENT_CATEGORIES]);
  });

  it('applies the admin building defaults', () => {
    useBuildingDefaults({
      availableCategories: ['questionStems', 'actionVerbs', 'activityTypes'],
      defaultEnabledCategories: ['actionVerbs', 'activityTypes'],
    });
    render(<BloomsDetailWidget widget={detail} />);
    expect(shownCategories()).toEqual(['actionVerbs', 'activityTypes']);
  });
});
