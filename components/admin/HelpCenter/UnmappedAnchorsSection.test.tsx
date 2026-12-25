import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TourAnchorQueueItem } from '@/components/tours/anchorQueue';
import { TOUR_EDIT_EVENT } from '@/components/tours/editor/tourEditStore';
import { UnmappedAnchorsSection } from './UnmappedAnchorsSection';

const h = vi.hoisted(() => ({
  items: [] as TourAnchorQueueItem[],
  rebind: vi.fn(),
  dismiss: vi.fn(),
  loadBuildingSet: vi.fn(),
  saveBuildingSetDoc: vi.fn(),
}));

vi.mock('@/components/tours/anchorQueueStore', () => ({
  useTourAnchorQueue: () => ({ items: h.items, loading: false, error: false }),
  dismissQueueItem: h.dismiss,
}));

vi.mock('@/components/tours/anchorQueueRebind', () => ({
  rebindQueueItem: h.rebind,
}));

vi.mock('@/hooks/useGuidedLearning', () => ({
  useGuidedLearning: () => ({
    buildingSets: [{ id: 'set-1', title: 'Library tour', updatedAt: 1 }],
  }),
  loadBuildingSet: h.loadBuildingSet,
  saveBuildingSetDoc: h.saveBuildingSetDoc,
}));

const item = (
  fingerprint: string,
  extra: Partial<TourAnchorQueueItem>
): TourAnchorQueueItem => ({
  fingerprint,
  status: 'open',
  suggestedId: `button.${fingerprint}`,
  role: 'button',
  name: fingerprint,
  widgetType: null,
  pathname: '/',
  nearestAnchor: null,
  ancestors: [{ tag: 'button' }],
  htmlExcerpt: '<button></button>',
  occurrences: [{ setId: 'set-1', stepId: `step-${fingerprint}` }],
  ...extra,
});

const rowFor = (id: string) =>
  screen
    .getAllByTestId('unmapped-item')
    .find((row) => row.textContent?.includes(`button.${id}`)) as HTMLElement;

const renderSection = () => {
  const props = {
    titles: new Map([['set-1', 'Clock tour']]),
    onOpenStep: vi.fn(),
    loadSet: vi.fn(),
    saveSet: vi.fn(),
  };
  render(<UnmappedAnchorsSection {...props} />);
  return props;
};

beforeEach(() => {
  h.dismiss.mockReset();
  h.dismiss.mockResolvedValue(undefined);
  h.rebind.mockReset();
  h.rebind.mockResolvedValue(1);
  h.items = [
    item('open', {}),
    item('mapped', {
      status: 'pr-open',
      anchorId: 'sidebar.boards',
      prUrl: 'https://github.com/o/r/pull/7',
    }),
    item('waiting', { status: 'pr-open', anchorId: 'not.deployed.yet' }),
    item('human', {
      status: 'needs-human',
      reason: 'Rendered by a third-party embed',
    }),
    item('done', { status: 'rebound', anchorId: 'sidebar.boards' }),
  ];
});

describe('UnmappedAnchorsSection', () => {
  it('shows status chips, the PR link and the needs-human reason', () => {
    renderSection();
    expect(within(rowFor('open')).getByText('Open')).toBeInTheDocument();
    expect(within(rowFor('mapped')).getByText('Mapped')).toBeInTheDocument();
    expect(
      within(rowFor('mapped')).getByRole('link', { name: 'Pull request' })
    ).toHaveAttribute('href', 'https://github.com/o/r/pull/7');
    expect(
      within(rowFor('waiting')).getByText('Waiting for deploy')
    ).toBeInTheDocument();
    expect(
      within(rowFor('human')).getByText('Rendered by a third-party embed')
    ).toBeInTheDocument();
    expect(within(rowFor('done')).getByText('Rebound')).toBeInTheDocument();
  });

  it('offers Rebind only when this build registers the anchor', async () => {
    const props = renderSection();
    expect(
      within(rowFor('waiting')).queryByRole('button', { name: /Rebind/ })
    ).not.toBeInTheDocument();
    expect(
      within(rowFor('done')).queryByRole('button', { name: /Rebind/ })
    ).not.toBeInTheDocument();
    const rebind = within(rowFor('mapped')).getByRole('button', {
      name: 'Rebind 1 step',
    });
    await act(async () => {
      fireEvent.click(rebind);
      await Promise.resolve();
    });
    expect(h.rebind).toHaveBeenCalledWith(
      expect.objectContaining({ fingerprint: 'mapped' }),
      { load: props.loadSet, save: props.saveSet }
    );
  });

  it('says so when a rebind fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    h.rebind.mockRejectedValue(new Error('conflict'));
    renderSection();
    await act(async () => {
      fireEvent.click(
        within(rowFor('mapped')).getByRole('button', { name: /Rebind/ })
      );
      await Promise.resolve();
    });
    expect(within(rowFor('mapped')).getByRole('alert')).toHaveTextContent(
      "Couldn't rebind. Try again."
    );
  });

  it('offers Dismiss on needs-human rows only and shows a failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    h.items = [
      item('human', { status: 'needs-human', reason: 'in an iframe' }),
      item('open', {}),
    ];
    h.dismiss.mockRejectedValue(new Error('denied'));
    renderSection();
    expect(
      within(rowFor('open')).queryByRole('button', { name: 'Dismiss' })
    ).toBeNull();
    await act(async () => {
      fireEvent.click(
        within(rowFor('human')).getByRole('button', { name: 'Dismiss' })
      );
      await Promise.resolve();
    });
    expect(h.dismiss).toHaveBeenCalledWith(
      expect.objectContaining({ fingerprint: 'human' })
    );
    expect(within(rowFor('human')).getByRole('alert')).toHaveTextContent(
      "Couldn't update. Try again."
    );
  });

  it('opens a clicked-in step through the given handler', () => {
    const props = renderSection();
    fireEvent.click(
      within(rowFor('open')).getByRole('button', {
        name: 'Edit Clock tour',
      })
    );
    expect(props.onOpenStep).toHaveBeenCalledWith('set-1', 'step-open');
  });

  it('copies only the open items', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText } });
    renderSection();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy all' }));
      await Promise.resolve();
    });
    const text = (writeText.mock.calls[0] as unknown as [string])[0];
    expect(text).toContain('button.open');
    expect(text).not.toContain('button.mapped');
    expect(
      await screen.findByRole('button', { name: 'Copied' })
    ).toBeInTheDocument();
  });

  it('works with no props: library titles, building saves and the tour editor', async () => {
    h.items = [
      item('mapped', { status: 'pr-open', anchorId: 'sidebar.boards' }),
    ];
    const onEdit = vi.fn();
    window.addEventListener(TOUR_EDIT_EVENT, onEdit);
    render(<UnmappedAnchorsSection />);
    fireEvent.click(
      within(rowFor('mapped')).getByRole('button', {
        name: 'Edit Library tour',
      })
    );
    window.removeEventListener(TOUR_EDIT_EVENT, onEdit);
    expect((onEdit.mock.calls[0][0] as CustomEvent).detail).toEqual({
      setId: 'set-1',
      stepId: 'step-mapped',
      origin: 'help-center',
    });
    await act(async () => {
      fireEvent.click(
        within(rowFor('mapped')).getByRole('button', { name: /Rebind/ })
      );
      await Promise.resolve();
    });
    expect(h.rebind).toHaveBeenCalledWith(
      expect.objectContaining({ fingerprint: 'mapped' }),
      { load: h.loadBuildingSet, save: h.saveBuildingSetDoc }
    );
  });
});
