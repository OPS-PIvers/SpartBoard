import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { WhatsNewModal } from '@/components/layout/WhatsNewModal';
import type { ChangelogEntry } from '@/hooks/useChangelog';
import { TOUR_START_EVENT } from '@/components/tours/tourState';

interface ChangelogHookReturn {
  entries: ChangelogEntry[];
  loading: boolean;
  error: Error | null;
  latestVersion: string | null;
  entriesSinceCurrent: (v: string) => ChangelogEntry[];
}

const useChangelogMock = vi.fn<() => ChangelogHookReturn>();
const writeLastSeenVersionMock = vi.fn<(v: string | null) => void>();

const tours = vi.hoisted(() => ({
  runnable: vi.fn<(id: string) => boolean | undefined>(),
  watch: vi.fn(() => () => undefined),
}));
vi.mock('@/components/tours/publishedTours', () => ({
  watchTours: tours.watch,
  getToursVersion: () => 0,
  isTourRunnable: tours.runnable,
  loadRunnableTour: vi.fn(),
}));

vi.mock('@/hooks/useChangelog', () => ({
  useChangelog: () => useChangelogMock(),
  writeLastSeenVersion: (v: string | null) => writeLastSeenVersionMock(v),
}));

const detailsOnlyEntry: ChangelogEntry = {
  version: '2026.05.18',
  date: '2026-05-18',
  title: "What's New panel introduced",
  details: [
    {
      type: 'feature',
      text: 'A single, themeless feature bullet for the baseline test.',
    },
  ],
};

const baseHookReturn = (entries: ChangelogEntry[]) => ({
  entries,
  loading: false,
  error: null,
  latestVersion: entries[0]?.version ?? null,
  entriesSinceCurrent: vi.fn(() => entries),
});

const renderModal = (entries: ChangelogEntry[]) => {
  useChangelogMock.mockReturnValue(baseHookReturn(entries));
  return render(
    <WhatsNewModal
      isOpen
      onClose={vi.fn()}
      mode="browse"
      currentVersion={entries[0]?.version ?? ''}
    />
  );
};

describe('WhatsNewModal — no-overview entries', () => {
  beforeEach(() => {
    useChangelogMock.mockReset();
    writeLastSeenVersionMock.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('renders the details list flat under the type heading', () => {
    renderModal([detailsOnlyEntry]);
    expect(screen.getByText("What's New panel introduced")).toBeInTheDocument();
    expect(screen.getByText('New')).toBeInTheDocument();
    expect(
      screen.getByText(/single, themeless feature bullet/)
    ).toBeInTheDocument();
  });

  it('shows no "Read full update" disclosure when overview is absent', () => {
    renderModal([detailsOnlyEntry]);
    expect(
      screen.queryByRole('button', { name: /read full update/i })
    ).not.toBeInTheDocument();
  });

  it('formats the entry date as a long human string in English', () => {
    renderModal([detailsOnlyEntry]);
    expect(screen.getByText('May 18, 2026')).toBeInTheDocument();
  });

  it('does not render the version slug or "Your build" badge', () => {
    renderModal([detailsOnlyEntry]);
    expect(screen.queryByText('2026.05.18')).not.toBeInTheDocument();
    expect(screen.queryByText(/your build/i)).not.toBeInTheDocument();
  });

  it('renders multiple entries with separators', () => {
    const second: ChangelogEntry = {
      version: '2026.05.10',
      date: '2026-05-10',
      title: 'Older release',
      details: [{ type: 'fix', text: 'Bug squashed.' }],
    };
    renderModal([detailsOnlyEntry, second]);
    expect(screen.getByText('Older release')).toBeInTheDocument();
    expect(document.querySelectorAll('section')).toHaveLength(2);
  });

  it('marks the latest version as seen when the modal opens', () => {
    renderModal([detailsOnlyEntry]);
    expect(writeLastSeenVersionMock).toHaveBeenCalledWith('2026.05.18');
  });

  it('treats an empty overview array as no overview (renders flat details, no disclosure)', () => {
    const emptyOverviewEntry: ChangelogEntry = {
      version: '2026.05.19',
      date: '2026-05-19',
      title: 'Empty overview entry',
      overview: [],
      details: [
        {
          type: 'feature',
          text: 'The only bullet, rendered flat under "New".',
        },
      ],
    };
    renderModal([emptyOverviewEntry]);
    expect(
      screen.getByText('The only bullet, rendered flat under "New".')
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /read full update/i })
    ).not.toBeInTheDocument();
  });
});

describe('WhatsNewModal — preview mode', () => {
  beforeEach(() => {
    useChangelogMock.mockReset();
    writeLastSeenVersionMock.mockReset();
  });

  it('renders only entries newer than currentVersion', () => {
    const newer: ChangelogEntry = {
      version: '2026.06.01',
      date: '2026-06-01',
      title: 'Newer release',
      details: [{ type: 'feature', text: 'New bullet.' }],
    };
    const current: ChangelogEntry = {
      version: '2026.05.18',
      date: '2026-05-18',
      title: "Current build's release",
      details: [{ type: 'fix', text: 'Old bullet.' }],
    };
    useChangelogMock.mockReturnValue({
      entries: [newer, current],
      loading: false,
      error: null,
      latestVersion: newer.version,
      entriesSinceCurrent: vi.fn((v: string) =>
        v === current.version ? [newer] : [newer, current]
      ),
    });
    render(
      <WhatsNewModal
        isOpen
        onClose={vi.fn()}
        mode="preview"
        currentVersion={current.version}
      />
    );
    expect(screen.getByText('Newer release')).toBeInTheDocument();
    expect(
      screen.queryByText("Current build's release")
    ).not.toBeInTheDocument();
  });
});

describe('WhatsNewModal — overview rendering', () => {
  beforeEach(() => {
    useChangelogMock.mockReset();
    writeLastSeenVersionMock.mockReset();
  });

  const overviewEntry: ChangelogEntry = {
    version: '2026.05.19',
    date: '2026-05-19',
    title: 'Collections release',
    overview: [
      {
        type: 'feature',
        subtitle: 'Collections',
        items: [
          { text: 'Group your boards into folders.' },
          { text: 'Share a whole Collection.' },
        ],
      },
      {
        type: 'improvement',
        subtitle: 'Quiz response security',
        items: [{ text: 'Unlock one student at a time.' }],
      },
      {
        type: 'fix',
        items: [{ text: 'A direct fix bullet under the Fixes heading.' }],
      },
    ],
    details: [
      {
        type: 'feature',
        text: 'Collections — group your boards into folders.',
      },
      {
        type: 'fix',
        text: 'A patch-notes fix bullet (different from the overview Fixes bullet).',
      },
    ],
  };

  it('renders themed subtitles under the right type buckets', () => {
    renderModal([overviewEntry]);
    expect(screen.getByText('New')).toBeInTheDocument();
    expect(screen.getByText('Improvements')).toBeInTheDocument();
    expect(screen.getByText('Fixes')).toBeInTheDocument();
    expect(screen.getByText('Collections')).toBeInTheDocument();
    expect(screen.getByText('Quiz response security')).toBeInTheDocument();
  });

  it('renders bullets under each themed section', () => {
    renderModal([overviewEntry]);
    expect(
      screen.getByText('Group your boards into folders.')
    ).toBeInTheDocument();
    expect(screen.getByText('Share a whole Collection.')).toBeInTheDocument();
    expect(
      screen.getByText('Unlock one student at a time.')
    ).toBeInTheDocument();
  });

  it('renders a theme-less section with no subtitle, bullets flat under the type heading', () => {
    renderModal([overviewEntry]);
    expect(
      screen.getByText('A direct fix bullet under the Fixes heading.')
    ).toBeInTheDocument();
  });

  it('renders nested sub-bullets under their parent', () => {
    const nestedEntry: ChangelogEntry = {
      version: '2026.05.19',
      date: '2026-05-19',
      title: 'Nested bullets entry',
      overview: [
        {
          type: 'improvement',
          subtitle: 'Quiz response security',
          items: [
            {
              text: 'Two new options when publishing quiz results:',
              items: [
                { text: 'Watermark for screenshots.' },
                { text: 'Tab-navigation lock.' },
              ],
            },
          ],
        },
      ],
      details: [{ type: 'improvement', text: 'Patch-notes entry.' }],
    };
    renderModal([nestedEntry]);
    expect(
      screen.getByText('Two new options when publishing quiz results:')
    ).toBeInTheDocument();
    expect(screen.getByText('Watermark for screenshots.')).toBeInTheDocument();
    expect(screen.getByText('Tab-navigation lock.')).toBeInTheDocument();

    const parentLi = screen
      .getByText('Two new options when publishing quiz results:')
      .closest('li');
    if (!parentLi) throw new Error('expected parent <li> to exist');
    expect(parentLi.querySelector('ul')).not.toBeNull();
  });
});

describe('WhatsNewModal — disclosure', () => {
  beforeEach(() => {
    useChangelogMock.mockReset();
    writeLastSeenVersionMock.mockReset();
  });

  const overviewEntry: ChangelogEntry = {
    version: '2026.05.19',
    date: '2026-05-19',
    title: 'Disclosure test entry',
    overview: [
      {
        type: 'feature',
        subtitle: 'Headline theme',
        items: [{ text: 'Curated overview bullet that is always visible.' }],
      },
    ],
    details: [
      {
        type: 'feature',
        text: 'Exhaustive detail bullet that is hidden until expanded.',
      },
      { type: 'fix', text: 'Bug fix from the patch notes.' },
    ],
  };

  it('shows the "Read full update" button when overview is present', () => {
    renderModal([overviewEntry]);
    expect(
      screen.getByRole('button', { name: /read full update/i })
    ).toBeInTheDocument();
  });

  it('does not render the details list when collapsed', () => {
    renderModal([overviewEntry]);
    expect(
      screen.queryByText(/exhaustive detail bullet/i)
    ).not.toBeInTheDocument();
  });

  it('reveals details and swaps to "Show less" when the disclosure is clicked', async () => {
    const user = userEvent.setup();
    renderModal([overviewEntry]);
    const button = screen.getByRole('button', { name: /read full update/i });
    await user.click(button);
    expect(screen.getByText(/exhaustive detail bullet/i)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /show less/i })
    ).toBeInTheDocument();
  });

  it('wires aria-expanded and aria-controls to the details region', async () => {
    const user = userEvent.setup();
    renderModal([overviewEntry]);
    const button = screen.getByRole('button', { name: /read full update/i });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    const controlsId = button.getAttribute('aria-controls');
    expect(controlsId).toBeTruthy();
    if (!controlsId) return;
    expect(document.getElementById(controlsId)).toBeNull();
    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(controlsId)).not.toBeNull();
  });
});

describe('WhatsNewModal — live tour entries', () => {
  const tourEntry: ChangelogEntry = { ...detailsOnlyEntry, tourSetId: 'set-1' };

  const renderWithAuth = (onClose = vi.fn()) => {
    useChangelogMock.mockReturnValue(baseHookReturn([tourEntry]));
    render(
      <WhatsNewModal
        isOpen
        onClose={onClose}
        mode="browse"
        currentVersion={tourEntry.version}
      />
    );
    return onClose;
  };

  beforeEach(() => {
    tours.runnable.mockReturnValue(true);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('closes and starts the entry tour from Show me', async () => {
    const user = userEvent.setup();
    const started = vi.fn();
    window.addEventListener(TOUR_START_EVENT, started);
    const onClose = renderWithAuth();
    await user.click(await screen.findByRole('button', { name: 'Show me' }));
    expect(onClose).toHaveBeenCalled();
    expect(
      (started.mock.calls[0][0] as CustomEvent<{ setId: string }>).detail
    ).toEqual({ setId: 'set-1' });
    window.removeEventListener(TOUR_START_EVENT, started);
  });

  it('hides Show me when the set has no published tour', async () => {
    tours.runnable.mockReturnValue(false);
    renderWithAuth();
    await waitFor(() => expect(tours.watch).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
    });
    expect(
      screen.queryByRole('button', { name: 'Show me' })
    ).not.toBeInTheDocument();
  });
});
