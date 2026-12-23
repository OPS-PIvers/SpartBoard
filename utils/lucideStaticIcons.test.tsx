import { describe, it, expect } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { Circle } from 'lucide-react';
import {
  getLoadedLucideIconMap,
  getNamedLucideIcon,
} from '@/utils/lucideIconMap';
import { STATIC_LUCIDE_ICONS } from '@/utils/lucideStaticIcons';
import { COMMON_INSTRUCTIONAL_ICONS } from '@/config/instructionalIcons';
import { MATERIAL_ICON_OPTIONS } from '@/components/widgets/MaterialsWidget/constants';
import { ICON_OPTIONS } from '@/components/admin/starterPackIcons';
import { ROUTINES } from '@/config/instructionalRoutines';

const classOf = (testId: string) =>
  screen.getByTestId(testId).getAttribute('class') ?? '';

describe('static lucide icons', () => {
  it('covers every icon the pickers and default routines offer', () => {
    const offered = [
      ...COMMON_INSTRUCTIONAL_ICONS,
      ...MATERIAL_ICON_OPTIONS,
      ...ICON_OPTIONS,
      ...ROUTINES.flatMap((routine) => [
        routine.icon,
        ...routine.steps.map((step) => step.icon),
      ]),
    ].filter((name): name is string => Boolean(name));

    expect(offered.filter((name) => !STATIC_LUCIDE_ICONS[name])).toEqual([]);
  });

  it('draws a listed icon at once without loading the full set', () => {
    const Icon = getNamedLucideIcon('BookOpen', Circle);
    render(<Icon data-testid="listed" />);

    expect(classOf('listed')).toContain('lucide-book-open');
    expect(Object.keys(getLoadedLucideIconMap())).toHaveLength(0);
  });

  it('loads the full set to draw a saved name that is not listed', async () => {
    expect(STATIC_LUCIDE_ICONS.Anchor).toBeUndefined();
    const Icon = getNamedLucideIcon('Anchor', Circle);
    render(<Icon data-testid="unlisted" />);

    await waitFor(() => expect(classOf('unlisted')).toContain('lucide-anchor'));
  });
});
