import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { UnlicensedScreen } from '@/components/auth/UnlicensedScreen';

const signOut = vi.fn(() => Promise.resolve());

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ signOut, user: { email: 'teacher@lakeview.example' } }),
}));

describe('UnlicensedScreen', () => {
  it('explains the district has no license and offers only Sign out', () => {
    render(<UnlicensedScreen />);
    expect(screen.getByText(/doesn.t have a .* license/)).toBeInTheDocument();
    expect(
      screen.getByText('Signed in as teacher@lakeview.example')
    ).toBeInTheDocument();
    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]);
    expect(signOut).toHaveBeenCalled();
  });
});
