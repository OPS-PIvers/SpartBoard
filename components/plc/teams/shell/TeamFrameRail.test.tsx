import { fireEvent, render, screen } from '@testing-library/react';
import { Target } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { findTourAnchor } from '@/components/tours/resolveTourAnchor';
import { TeamFrameRail } from './TeamFrameRail';

describe('TeamFrameRail tour anchors', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    'teams.menu.members',
    'plc-home.members-avatars',
    'teams.members.manage',
  ])('opens members from the %s anchor', (anchor) => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 200, 40)
    );
    const onMembers = vi.fn();
    render(
      <TeamFrameRail
        people={[]}
        memberCount={5}
        pages={[{ id: 'targets', label: 'Learning Targets', icon: Target }]}
        activePage={null}
        onPage={() => undefined}
        onMembers={onMembers}
      />
    );
    const found = findTourAnchor({ anchor });
    expect(found).not.toBeNull();
    expect(screen.getByRole('button', { name: /Members/ })).toContainElement(
      found
    );
    fireEvent.click(found as HTMLElement);
    expect(onMembers).toHaveBeenCalledTimes(1);
  });
});
