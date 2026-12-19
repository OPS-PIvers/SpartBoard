import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { TeacherDirectoryScreen } from './TeacherDirectoryScreen';

const state = vi.hoisted(() => ({
  boards: {
    shares: [],
    loading: false,
    error: null as string | null,
    denied: false,
  },
  collections: {
    collections: [],
    loading: false,
    errored: false,
    denied: false,
  },
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({ signOut: vi.fn() }),
}));
vi.mock('@/hooks/useAdminBuildings', () => ({ useAdminBuildings: () => [] }));
vi.mock('@/hooks/useSubstituteShares', () => ({
  useSubstituteShares: () => state.boards,
}));
vi.mock('./useSubCollectionShares', () => ({
  useSubCollectionShares: () => state.collections,
}));
vi.mock('./tours/SubsHelpButton', () => ({ SubsHelpButton: () => null }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, o?: { defaultValue?: string }) => o?.defaultValue ?? _k,
  }),
}));

const renderScreen = () =>
  render(
    <TeacherDirectoryScreen
      buildingId="omhs"
      onPickBoard={vi.fn()}
      onPickCollectionBoard={vi.fn()}
      onChangeBuilding={vi.fn()}
    />
  );

describe('TeacherDirectoryScreen permission-denied', () => {
  it('shows the not-open screen when the board list read is refused', () => {
    state.boards = { ...state.boards, denied: true, error: 'denied' };
    state.collections = { ...state.collections, denied: false };
    renderScreen();
    expect(
      screen.getByText("The Substitute Portal isn't open to you")
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Your district hasn't opened the Substitute Portal to your account yet."
      )
    ).toBeTruthy();
    expect(screen.queryByText('No boards shared yet')).toBeNull();
  });

  it('shows the not-open screen when the collection read is refused', () => {
    state.boards = { ...state.boards, denied: false, error: null };
    state.collections = { ...state.collections, denied: true, errored: true };
    renderScreen();
    expect(
      screen.getByText("The Substitute Portal isn't open to you")
    ).toBeTruthy();
  });

  it('keeps the empty directory when nothing was refused', () => {
    state.boards = { ...state.boards, denied: false, error: null };
    state.collections = { ...state.collections, denied: false, errored: false };
    renderScreen();
    expect(screen.getByText('No boards shared yet')).toBeTruthy();
  });
});
