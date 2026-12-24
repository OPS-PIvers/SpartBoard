import { render, screen } from '@testing-library/react';
import { Button } from './Button';
import { describe, it, expect } from 'vitest';

describe('Button', () => {
  it('renders correctly with default props', () => {
    render(<Button>Click me</Button>);
    const button = screen.getByRole('button', { name: /click me/i });
    expect(button).toBeInTheDocument();
    expect(button).toHaveClass('bg-brand-blue-primary');
  });

  it('renders dark variant correctly', () => {
    render(<Button variant="dark">Dark Button</Button>);
    const button = screen.getByRole('button', { name: /dark button/i });
    expect(button).toHaveClass('bg-brand-gray-dark');
    expect(button).toHaveClass('text-white');
  });

  it('renders secondary variant correctly', () => {
    render(<Button variant="secondary">Secondary Button</Button>);
    const button = screen.getByRole('button', { name: /secondary button/i });
    expect(button).toHaveClass('bg-slate-200');
  });

  it('uses a WCAG AA contrast color for ghost variant resting text', () => {
    render(<Button variant="ghost">Ghost Button</Button>);
    const button = screen.getByRole('button', { name: /ghost button/i });
    expect(button).toHaveClass('text-slate-600');
    expect(button).not.toHaveClass('text-slate-400');
  });

  it('exposes a high-contrast focus-visible ring for keyboard users', () => {
    render(<Button>Focus me</Button>);
    const button = screen.getByRole('button', { name: /focus me/i });
    expect(button).toHaveClass('focus-visible:ring-2');
    expect(button).toHaveClass('focus-visible:ring-brand-blue-primary');
    expect(button).toHaveClass('focus-visible:ring-offset-2');
    expect(button).toHaveClass('focus-visible:ring-offset-white');
  });

  it('presses to 97% when enabled', () => {
    render(<Button>Press me</Button>);
    const button = screen.getByRole('button', { name: /press me/i });
    expect(button).toHaveClass('enabled:active:scale-[0.97]');
  });

  it('shows loading spinner when isLoading is true', () => {
    render(<Button isLoading>Click me</Button>);
    const button = screen.getByRole('button', { name: 'Click me' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button.querySelector('.animate-spin')).not.toBeNull();
  });

  it('keeps the label in place while loading so the width holds', () => {
    render(<Button isLoading>Click me</Button>);
    expect(screen.getByText('Click me')).toHaveClass('opacity-0');
  });
});
