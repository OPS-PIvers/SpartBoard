import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import type { SubstituteShareDoc } from '@/hooks/useSubstituteShares';

const NAV_SOURCE = {
  boardIds: ['b1', 'b2'],
  boards: [
    { id: 'b1', name: 'Warm up', sectionId: 'root', order: 0 },
    { id: 'b2', name: 'Reading', sectionId: 'root', order: 1 },
  ],
  sections: [{ id: 'root', name: '' }],
  defaultBoardId: 'b1',
};

const BOARD_NAMES: Record<string, string> = { b1: 'Warm up', b2: 'Reading' };

let stillLoading = new Set<string>();
let readError: string | null = null;
let attempts: number[] = [];
let readVersion = 1;
let liveVersion: number | null = 1;
let boardKeys: string[] = [];
let contentVersions: number[] = [];

const makeShare = (boardId: string): SubstituteShareDoc =>
  ({
    shareId: 'share-1',
    name: `${BOARD_NAMES[boardId]} v${readVersion}`,
    widgets: [],
    initialState: [],
    expiresAt: Date.now() + 60_000,
    buildingId: 'ohs',
  }) as unknown as SubstituteShareDoc;

vi.mock('@/hooks/useSubstituteShares', () => ({
  useSubstituteCollectionBoard: (
    _shareId: string,
    boardId: string,
    _buildingId: string,
    attempt = 0
  ) => {
    attempts.push(attempt);
    if (readError) {
      return {
        share: null,
        loading: false,
        error: readError,
        navSource: null,
        contentVersion: null,
      };
    }
    if (stillLoading.has(boardId)) {
      return {
        share: null,
        loading: true,
        error: null,
        navSource: null,
        contentVersion: null,
      };
    }
    return {
      share: makeShare(boardId),
      loading: false,
      error: null,
      navSource: NAV_SOURCE,
      contentVersion: readVersion,
    };
  },
  useSubShareContentVersion: () => liveVersion,
}));

vi.mock('@/components/subs/SubsDashboardProvider', () => ({
  SubsDashboardProvider: ({
    boardKey,
    contentVersion,
    children,
  }: {
    boardKey: string;
    contentVersion: number;
    children: React.ReactNode;
  }) => {
    boardKeys.push(boardKey);
    contentVersions.push(contentVersion);
    return <>{children}</>;
  },
}));

vi.mock('@/hooks/useSubstituteRosters', () => ({
  useSubstituteRosters: () => ({
    rosters: [],
    status: 'none',
    loadRosters: () => Promise.resolve(),
  }),
}));

vi.mock('@/components/subs/SubBoardScreen', () => ({
  SubBoardScreenContent: ({ share }: { share: SubstituteShareDoc }) => (
    <div data-testid="board">{share.name}</div>
  ),
  ExpiredOrErrorPanel: ({ message }: { message: string }) => (
    <div data-testid="panel">{message}</div>
  ),
}));

import { SubCollectionBoardScreen } from '@/components/subs/SubCollectionBoardScreen';

const renderScreen = (boardId = 'b1') =>
  render(
    <SubCollectionBoardScreen
      shareId="share-1"
      boardId={boardId}
      buildingId="ohs"
      onBackToDirectory={noop}
      onChangeBuilding={noop}
    />
  );

const noop = () => undefined;

const nextButton = () => screen.getByRole('button', { name: 'Next board' });
const prevButton = () => screen.getByRole('button', { name: 'Previous board' });
const reloadButton = () => screen.getByRole('button', { name: 'Reload' });

describe('SubCollectionBoardScreen', () => {
  beforeEach(() => {
    stillLoading = new Set();
    readError = null;
    attempts = [];
    boardKeys = [];
    contentVersions = [];
    readVersion = 1;
    liveVersion = 1;
  });

  it('opens the board the link named, with the collection’s navigator', () => {
    renderScreen('b2');
    expect(screen.getByTestId('board')).toHaveTextContent('Reading');
    expect(screen.getByText('2 of 2')).toBeInTheDocument();
  });

  it('walks to the next board in place', () => {
    renderScreen('b1');
    fireEvent.click(nextButton());
    expect(screen.getByTestId('board')).toHaveTextContent('Reading');
    expect(screen.getByText('2 of 2')).toBeInTheDocument();
  });

  it('keeps the open board on screen while the next one is read', () => {
    renderScreen('b1');
    stillLoading = new Set(['b2']);
    fireEvent.click(nextButton());
    expect(screen.getByTestId('board')).toHaveTextContent('Warm up');
    expect(screen.getByRole('status')).toHaveTextContent('Opening…');
  });

  it('shows a spinner rather than a board before the first read lands', () => {
    stillLoading = new Set(['b1']);
    renderScreen('b1');
    expect(screen.queryByTestId('board')).not.toBeInTheDocument();
    expect(screen.queryByTestId('panel')).not.toBeInTheDocument();
  });

  it('keeps the open board when the next one fails to read', () => {
    renderScreen('b1');
    readError = 'This board is not part of the shared Collection.';
    fireEvent.click(nextButton());
    expect(screen.getByTestId('board')).toHaveTextContent('Warm up');
    expect(screen.queryByTestId('panel')).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'This board is not part of the shared Collection. You are still on “Warm up v1”.'
    );
  });

  it('re-reads the same board when the sub tries again', () => {
    renderScreen('b1');
    readError = 'This board could not be loaded.';
    fireEvent.click(nextButton());
    expect(Math.max(...attempts)).toBe(0);

    readError = null;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(Math.max(...attempts)).toBe(1);
    expect(screen.getByTestId('board')).toHaveTextContent('Reading');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  describe('a teacher pushing new boards', () => {
    const banner = () => screen.queryByText(/updated these boards/);

    it('says nothing while the content has not moved', () => {
      renderScreen('b1');
      expect(banner()).not.toBeInTheDocument();
    });

    it('offers a reload once the teacher has pushed', () => {
      liveVersion = 2;
      renderScreen('b1');
      expect(banner()).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Reload' })
      ).toBeInTheDocument();
    });

    it('leaves the open board alone until the sub accepts', () => {
      liveVersion = 2;
      renderScreen('b1');
      expect(screen.getByTestId('board')).toHaveTextContent('Warm up');
      expect(new Set(boardKeys)).toEqual(new Set(['b1::1']));
    });

    it('re-keys every board and re-reads on accept', () => {
      liveVersion = 2;
      renderScreen('b1');
      readVersion = 2;
      fireEvent.click(reloadButton());
      expect(Math.max(...attempts)).toBe(1);
      expect(boardKeys.at(-1)).toBe('b1::2');
      expect(contentVersions.at(-1)).toBe(2);
      expect(banner()).not.toBeInTheDocument();
      expect(screen.getByTestId('board')).toHaveTextContent('Warm up v2');
    });

    it('keeps asking when the sub walks to another board instead', () => {
      liveVersion = 2;
      renderScreen('b1');
      readVersion = 2;
      fireEvent.click(nextButton());
      expect(screen.getByTestId('board')).toHaveTextContent('Reading');
      expect(banner()).toBeInTheDocument();
      expect(boardKeys.at(-1)).toBe('b2::1');
    });

    it('shows a board the sub goes back to exactly as they left it', () => {
      liveVersion = 2;
      renderScreen('b1');
      readVersion = 2;
      fireEvent.click(nextButton());
      expect(screen.getByTestId('board')).toHaveTextContent('Reading v2');
      fireEvent.click(prevButton());
      expect(screen.getByTestId('board')).toHaveTextContent('Warm up v1');
      expect(boardKeys.at(-1)).toBe('b1::1');
      expect(banner()).toBeInTheDocument();
    });

    it('waits for the new content before re-keying on accept', () => {
      liveVersion = 2;
      const { rerender } = renderScreen('b1');
      readVersion = 2;
      stillLoading = new Set(['b1']);
      fireEvent.click(reloadButton());
      expect(screen.getByTestId('board')).toHaveTextContent('Warm up v1');
      expect(boardKeys).not.toContain('b1::2');
      expect(screen.getByRole('status')).toHaveTextContent('Opening…');

      stillLoading = new Set();
      rerender(
        <SubCollectionBoardScreen
          shareId="share-1"
          boardId="b1"
          buildingId="ohs"
          onBackToDirectory={noop}
          onChangeBuilding={noop}
        />
      );
      expect(screen.getByTestId('board')).toHaveTextContent('Warm up v2');
      expect(boardKeys.at(-1)).toBe('b1::2');
    });

    it('keeps the board and its work when the reload fails', () => {
      liveVersion = 2;
      renderScreen('b1');
      readError = 'This board could not be loaded.';
      fireEvent.click(reloadButton());
      expect(screen.getByTestId('board')).toHaveTextContent('Warm up v1');
      expect(boardKeys.at(-1)).toBe('b1::1');
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(banner()).toBeInTheDocument();
    });

    it('abandons a reload the sub walks away from', () => {
      liveVersion = 2;
      renderScreen('b1');
      readVersion = 2;
      stillLoading = new Set(['b1']);
      fireEvent.click(reloadButton());
      fireEvent.click(nextButton());
      expect(screen.getByTestId('board')).toHaveTextContent('Reading v2');

      stillLoading = new Set();
      fireEvent.click(prevButton());
      expect(screen.getByTestId('board')).toHaveTextContent('Warm up v1');
      expect(banner()).toBeInTheDocument();
      fireEvent.click(nextButton());
      expect(boardKeys.at(-1)).toBe('b2::1');
    });

    it('carries the reload onto the retry when its read fails', () => {
      liveVersion = 2;
      renderScreen('b1');
      readVersion = 2;
      readError = 'This board could not be loaded.';
      fireEvent.click(reloadButton());
      expect(boardKeys.at(-1)).toBe('b1::1');

      readError = null;
      fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
      expect(screen.getByTestId('board')).toHaveTextContent('Warm up v2');
      expect(boardKeys.at(-1)).toBe('b1::2');
      expect(contentVersions.at(-1)).toBe(2);
      expect(banner()).not.toBeInTheDocument();
    });

    it('says nothing when the watcher has nothing to report', () => {
      liveVersion = null;
      renderScreen('b1');
      expect(banner()).not.toBeInTheDocument();
    });
  });

  it('reports a board it could not read', () => {
    readError = 'This board is not part of the shared Collection.';
    renderScreen('b1');
    expect(screen.getByTestId('panel')).toHaveTextContent(
      'This board is not part of the shared Collection.'
    );
  });
});
