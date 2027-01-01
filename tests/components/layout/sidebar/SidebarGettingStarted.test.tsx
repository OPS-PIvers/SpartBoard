import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SidebarGettingStarted } from '@/components/layout/sidebar/SidebarGettingStarted';

const progress = vi.hoisted(() => ({
  value: { loading: true, essentials: [1, 2, 3], essentialsDone: 0 },
}));

vi.mock('@/hooks/useGettingStarted', () => ({
  useGettingStarted: () => progress.value,
}));

describe('SidebarGettingStarted', () => {
  it('holds its row while progress loads, without a count', () => {
    render(<SidebarGettingStarted onOpen={vi.fn()} />);
    expect(screen.getByRole('button')).toHaveTextContent('Getting Started');
    expect(screen.getByRole('button')).not.toHaveTextContent('of');
  });

  it('adds the count once progress is known', () => {
    progress.value = { ...progress.value, loading: false };
    render(<SidebarGettingStarted onOpen={vi.fn()} />);
    expect(screen.getByRole('button')).toHaveTextContent('0 of 3');
  });
});
