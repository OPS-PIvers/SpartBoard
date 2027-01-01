import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PageSkeleton, WidgetSkeleton } from '@/components/common/PageSkeleton';

const bones = (root: HTMLElement) =>
  Array.from(root.querySelectorAll<HTMLElement>('.animate-pl-sweep'));

describe('PageSkeleton variants', () => {
  it('keeps the toolbar and padding by default', () => {
    render(<PageSkeleton />);
    const root = screen.getByRole('status', { name: 'Loading' });
    const padded = root.querySelector<HTMLElement>('.px-4');
    expect(padded).not.toBeNull();
    expect(padded?.firstElementChild?.querySelector('.h-7')).not.toBeNull();
  });

  it('draws the dialog layout without padding or a toolbar', () => {
    render(<PageSkeleton layout="dialog" label="Loading packs..." />);
    const root = screen.getByRole('status', { name: 'Loading packs...' });
    expect(bones(root)).toHaveLength(8);
    expect(root.querySelector('.px-4')).toBeNull();
  });

  it('uses dark bones for the dark tone', () => {
    render(<PageSkeleton layout="list" tone="dark" />);
    const all = bones(screen.getByRole('status'));
    expect(all.every((b) => b.classList.contains('bg-slate-700'))).toBe(true);
  });

  it('sizes the widget version from its container', () => {
    render(<WidgetSkeleton label="Loading results" />);
    const status = screen.getByRole('status', { name: 'Loading results' });
    expect(status.style.containerType).toBe('size');
    expect(bones(status)).toHaveLength(4);
  });
});
