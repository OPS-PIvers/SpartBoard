import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GuidedLearningSet } from '@/types';
import { AuthContext, type AuthContextType } from '@/context/AuthContextValue';
import { WebToursPage } from './WebToursPage';

type Published = { set: unknown; publishedAt: number };

const who = vi.hoisted(() => ({ admin: true }));
vi.mock('./useTourAuthor', () => ({
  useTourAuthor: () => ({
    ready: true,
    admin: who.admin,
    author: true,
    passes: () => true,
  }),
}));
const fresh = vi.hoisted(() => ({
  articles: null as Record<
    string,
    { published: boolean; url: string | null; sentAt: number }
  > | null,
}));
vi.mock('./freshserviceArticles', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./freshserviceArticles')>()),
  useFreshserviceArticles: () => fresh.articles,
}));
const h = vi.hoisted(() => ({
  onDrafts: null as ((sets: GuidedLearningSet[]) => void) | null,
  onDraftsError: null as (() => void) | null,
  create: vi.fn<() => Promise<unknown>>(),
  load: vi.fn<(id: string) => Promise<unknown>>(),
  copy: vi.fn<(id: string, title: string) => Promise<boolean>>(),
  published: new Map<string, Published>(),
  health: new Map<string, unknown>(),
  runs: vi.fn<(id: string) => Promise<unknown[]>>(),
  publicUrl: null as string | null,
  save: vi.fn<(set: GuidedLearningSet) => Promise<void>>(),
  remove: vi.fn<(id: string) => Promise<void>>(),
  confirm: vi.fn<() => Promise<boolean>>(),
  requestOn: vi.fn<(after?: (url: string) => void) => void>(),
}));

vi.mock('@/components/tours/webTours', () => ({
  watchWebTourDrafts: (
    _adminDoc: unknown,
    onChange: (sets: GuidedLearningSet[]) => void,
    onError: () => void
  ) => {
    h.onDrafts = onChange;
    h.onDraftsError = onError;
    return () => undefined;
  },
  createWebTourDraft: () => h.create(),
  loadWebTourDraft: (id: string) => h.load(id),
  saveWebTourDraft: (set: GuidedLearningSet) => h.save(set),
  deleteWebTourDraft: (id: string) => h.remove(id),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: () => h.confirm() }),
}));
vi.mock('@/components/tours/tourRuns', () => ({
  loadTourRuns: (id: string) => h.runs(id),
}));
vi.mock('./WebTourEditor', () => ({
  WebTourEditor: ({
    initial,
    onClose,
    initialStepId,
    startCheck,
    startFix,
  }: {
    initial: GuidedLearningSet;
    onClose: () => void;
    initialStepId?: string;
    startCheck?: boolean;
    startFix?: boolean;
  }) => (
    <div data-testid="editor">
      {initial.id}
      {initialStepId ? ` at ${initialStepId}` : ''}
      {startCheck ? ' checking' : ''}
      {startFix ? ' fixing' : ''}
      <button onClick={onClose}>close editor</button>
    </div>
  ),
}));
vi.mock('./WebTourEditorRosters', () => ({
  WebTourEditorRosters: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));
vi.mock('./useCopyWebTourLink', () => ({
  useCopyWebTourLink: () => h.copy,
}));
vi.mock('./webTourListSources', () => ({
  watchPublishedWebTours: (
    _adminDoc: unknown,
    onChange: (tours: ReadonlyMap<string, unknown>) => void
  ) => {
    onChange(h.published);
    return () => undefined;
  },
  watchTourStats: (id: string, onChange: (stats: unknown) => void) => {
    const health = h.health.has(id)
      ? h.health.get(id)
      : {
          v: h.published.get(id)?.publishedAt,
          runs: 0,
          done: 0,
          steps: {},
        };
    onChange({
      counts: { plays: 12, finished: 1, linkViews: 0 },
      health,
      confirmed: true,
    });
    return () => undefined;
  },
}));
vi.mock('@/components/tours/publicLink/publicLinkStore', () => ({
  watchAllPublicLinks: (
    _adminDoc: unknown,
    onChange: (records: object) => void
  ) => {
    onChange({});
    return () => undefined;
  },
}));
vi.mock('@/components/tours/publicLink/usePublicLinkControls', () => ({
  usePublicLinkControls: () => ({
    footer: null,
    dialog: null,
    statusNote: null,
    publicUrl: h.publicUrl,
    status: h.publicUrl ? { kind: 'on', url: h.publicUrl } : { kind: 'off' },
    canTurnOn: true,
    requestOn: h.requestOn,
  }),
}));

const tour = (
  id: string,
  title: string,
  extra: Partial<GuidedLearningSet> = {}
): GuidedLearningSet =>
  ({
    id,
    title,
    surface: 'web',
    steps: [
      {
        id: `${id}-s1`,
        web: { urlPattern: 'https://example.com/*' },
      },
    ],
    updatedAt: 100,
    ...extra,
  }) as unknown as GuidedLearningSet;

const showDrafts = (sets: GuidedLearningSet[]) => act(() => h.onDrafts?.(sets));

describe('WebToursPage', () => {
  beforeEach(() => {
    h.onDrafts = null;
    h.onDraftsError = null;
    h.create.mockReset();
    h.load.mockReset();
    h.copy.mockReset();
    h.published = new Map();
    h.health = new Map();
    h.runs.mockReset().mockResolvedValue([]);
    fresh.articles = null;
    h.publicUrl = null;
    h.save.mockReset();
    h.remove.mockReset().mockResolvedValue(undefined);
    h.confirm.mockReset().mockResolvedValue(true);
    h.requestOn.mockReset();
    window.history.replaceState(null, '', '/web-tours');
    localStorage.clear();
  });

  it('lists the drafts newest first with their publish state', () => {
    h.published = new Map([
      ['b', { set: tour('b', 'Newer tour'), publishedAt: 200 }],
    ]);
    render(<WebToursPage />);
    showDrafts([
      tour('a', 'Older tour', { updatedAt: 1 }),
      tour('b', 'Newer tour', { updatedAt: 150 }),
    ]);
    const rows = screen.getAllByTestId('web-tour-row');
    expect(rows[0]).toHaveTextContent('Newer tour');
    expect(rows[0]).toHaveTextContent('Published');
    expect(rows[0]).toHaveTextContent('1 step · example.com');
    expect(rows[0]).toHaveTextContent('12 views · 1 finished');
    expect(rows[0]).not.toHaveTextContent('link view');
    expect(rows[1]).toHaveTextContent('Check tour');
    expect(rows[1]).not.toHaveTextContent('views');
    expect(
      screen.getByRole('button', { name: 'Play Older tour' })
    ).toBeDisabled();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    fireEvent.click(screen.getByRole('button', { name: 'Play Newer tour' }));
    expect(open).toHaveBeenCalledWith(
      `${window.location.origin}/tour/b`,
      '_blank',
      'noopener,noreferrer'
    );
    open.mockRestore();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('calls a tour changed only when its content differs from what was published', () => {
    h.published = new Map([
      ['a', { set: tour('a', 'Same tour'), publishedAt: 200 }],
      ['b', { set: tour('b', 'Old name'), publishedAt: 200 }],
    ]);
    render(<WebToursPage />);
    showDrafts([
      tour('a', 'Same tour', { updatedAt: 300 }),
      tour('b', 'Edited tour', { updatedAt: 300 }),
    ]);
    expect(
      screen.getByRole('button', {
        name: 'Check Edited tour, changed since publish',
      })
    ).toHaveAttribute('data-changed', 'true');
    expect(
      screen.queryByRole('button', { name: /Same tour, changed since publish/ })
    ).toBeNull();
  });

  it('shows who changed a tour last when it is not the author', () => {
    render(<WebToursPage />);
    showDrafts([
      tour('a', 'Tour A', {
        authorUid: 'u0',
        authorName: 'Pat Lee',
        updatedByUid: 'u1',
        updatedByName: 'Sam Roe',
      }),
      tour('b', 'Tour B', {
        authorUid: 'u0',
        authorName: 'Pat Lee',
        updatedByUid: 'u0',
        updatedByName: 'Pat Lee',
      }),
    ]);
    const rows = screen.getAllByTestId('web-tour-row');
    const a = rows.find((r) => r.textContent?.includes('Tour A'));
    const b = rows.find((r) => r.textContent?.includes('Tour B'));
    expect(a).toHaveTextContent('changed by Sam Roe');
    expect(b).not.toHaveTextContent('changed by');
  });

  it('shows an empty state and a load failure', () => {
    render(<WebToursPage />);
    showDrafts([]);
    expect(screen.getByText('No web tours yet')).toBeInTheDocument();
    act(() => h.onDraftsError?.());
    expect(screen.getByRole('alert')).toHaveTextContent(
      "Web tours couldn't load."
    );
  });

  it('creates a draft and opens it in the editor', async () => {
    h.create.mockResolvedValue(tour('new1', ''));
    render(<WebToursPage />);
    showDrafts([]);
    fireEvent.click(screen.getByRole('button', { name: /New web tour/ }));
    expect(await screen.findByTestId('editor')).toHaveTextContent('new1');
    fireEvent.click(screen.getByText('close editor'));
    expect(screen.queryByTestId('editor')).toBeNull();
  });

  it('shows the author and deletes a tour only after a yes', async () => {
    render(<WebToursPage />);
    showDrafts([tour('a', 'Tour A', { authorName: 'Pat Lee' })]);
    expect(screen.getByTestId('web-tour-row')).toHaveTextContent('by Pat Lee');
    h.confirm.mockResolvedValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: 'Delete Tour A' }));
    await act(() => Promise.resolve());
    expect(h.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete Tour A' }));
    expect(await screen.findByText('Web tour deleted.')).toBeInTheDocument();
    expect(h.remove).toHaveBeenCalledWith('a');
  });

  it('shows each tour in FreshService as a draft, published or needing an update', () => {
    const url = 'https://orono.freshservice.com/a/solutions/articles/7';
    fresh.articles = {
      a: { published: false, url, sentAt: 300 },
      b: { published: true, url: null, sentAt: 300 },
      c: { published: true, url, sentAt: 100 },
    };
    h.published = new Map(
      ['a', 'b', 'c', 'd'].map((id) => [
        id,
        { set: { surface: 'web', steps: [] }, publishedAt: 200 },
      ])
    );
    render(<WebToursPage />);
    showDrafts([
      tour('a', 'Tour A'),
      tour('b', 'Tour B'),
      tour('c', 'Tour C'),
      tour('d', 'Tour D'),
    ]);
    const cell = (title: string) =>
      within(
        screen
          .getAllByTestId('web-tour-row')
          .find((r) => r.textContent?.includes(title)) as HTMLElement
      ).getByTestId('web-tour-fresh');
    expect(cell('Tour A')).toHaveTextContent('Draft');
    expect(within(cell('Tour A')).getByRole('link')).toHaveAttribute(
      'href',
      url
    );
    expect(cell('Tour B')).toHaveTextContent('Published');
    expect(within(cell('Tour B')).queryByRole('link')).toBeNull();
    expect(cell('Tour C')).toHaveTextContent('Needs update');
    expect(cell('Tour D')).toBeEmptyDOMElement();

    const visible = () =>
      screen
        .getAllByTestId('web-tour-row')
        .map((r) => r.textContent?.match(/Tour [A-D]/)?.[0]);
    const pick = (value: string) =>
      fireEvent.change(screen.getByLabelText('FreshService'), {
        target: { value },
      });
    pick('unsent');
    expect(visible()).toEqual(['Tour D']);
    pick('stale');
    expect(visible()).toEqual(['Tour C']);
    pick('sent');
    expect(visible().sort()).toEqual(['Tour A', 'Tour B', 'Tour C']);
  });

  it('leaves the FreshService column and filter out when there is nothing to read', () => {
    render(<WebToursPage />);
    showDrafts([tour('a', 'Tour A')]);
    expect(screen.queryByTestId('web-tour-fresh')).toBeNull();
    expect(screen.queryByLabelText('FreshService')).toBeNull();
  });

  it('hides Delete from an author on a tour someone else made', () => {
    who.admin = false;
    try {
      render(<WebToursPage />);
      showDrafts([tour('a', 'Tour A', { authorUid: 'someone-else' })]);
      expect(screen.getByRole('button', { name: 'Edit Tour A' })).toBeVisible();
      expect(
        screen.queryByRole('button', { name: 'Delete Tour A' })
      ).toBeNull();
    } finally {
      who.admin = true;
    }
  });

  it('opens the editor from Edit, and starts the check from Check tour', async () => {
    render(<WebToursPage />);
    showDrafts([tour('a', 'Tour A')]);
    fireEvent.click(screen.getByRole('button', { name: 'Edit Tour A' }));
    expect(await screen.findByTestId('editor')).not.toHaveTextContent(
      'checking'
    );
    fireEvent.click(screen.getByText('close editor'));
    fireEvent.click(screen.getByRole('button', { name: 'Check Tour A' }));
    expect(await screen.findByTestId('editor')).toHaveTextContent('a checking');
  });

  it('stretches Edit over the whole row and keeps the other controls', () => {
    render(<WebToursPage />);
    showDrafts([tour('a', 'Tour A')]);
    const edit = screen.getByRole('button', { name: 'Edit Tour A' });
    expect(edit.className).toContain('after:inset-0');
    expect(
      screen.getByRole('button', { name: 'Delete Tour A' }).className
    ).toContain('z-10');
    fireEvent.click(screen.getByRole('button', { name: 'Rename Tour A' }));
    expect(screen.queryByTestId('editor')).not.toBeInTheDocument();
  });

  it('opens the editor from the raised cells that keep a tooltip', async () => {
    h.published = new Map([
      ['a', { set: tour('a', 'Tour A'), publishedAt: 200 }],
    ]);
    render(<WebToursPage />);
    showDrafts([tour('a', 'Tour A', { authorName: 'Pat Author' })]);
    const row = screen.getByTestId('web-tour-row');
    for (const cell of [
      () => within(row).getByTitle('Pat Author'),
      () =>
        within(screen.getByTestId('web-tour-row')).getByTitle('example.com'),
      () => screen.getByTestId('web-tour-counts'),
    ]) {
      fireEvent.click(cell());
      expect(await screen.findByTestId('editor')).toBeInTheDocument();
      fireEvent.click(screen.getByText('close editor'));
    }
  });

  it('shares the tour URL with a toast', async () => {
    h.copy.mockResolvedValue(true);
    h.published = new Map([
      ['a', { set: { surface: 'web', steps: [] }, publishedAt: 200 }],
    ]);
    render(<WebToursPage />);
    showDrafts([tour('a', 'Tour A')]);
    fireEvent.click(screen.getByRole('button', { name: 'Share Tour A' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Tour URL/ }));
      await Promise.resolve();
    });
    expect(h.copy).toHaveBeenCalledWith('a', 'Tour A');
    expect(screen.getByRole('status')).toHaveTextContent(
      'Tour URL copied. Share it with someone at Orono Schools.'
    );
  });

  it('copies the steps URL while public, and asks to make it public first otherwise', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    h.published = new Map([
      ['a', { set: { surface: 'web', steps: [] }, publishedAt: 200 }],
    ]);
    h.publicUrl = 'https://x.test/tour-steps/tok';
    const view = render(<WebToursPage />);
    showDrafts([tour('a', 'Tour A')]);
    fireEvent.click(screen.getByRole('button', { name: 'Share Tour A' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Steps URL/ }));
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenCalledWith('https://x.test/tour-steps/tok');
    expect(screen.getByRole('status')).toHaveTextContent('Steps URL copied.');
    view.unmount();

    h.publicUrl = null;
    render(<WebToursPage />);
    showDrafts([tour('a', 'Tour A')]);
    fireEvent.click(screen.getByRole('button', { name: 'Share Tour A' }));
    fireEvent.click(screen.getByRole('button', { name: /Steps URL/ }));
    expect(h.requestOn).toHaveBeenCalledTimes(1);
    await act(async () => {
      h.requestOn.mock.calls[0][0]?.('https://x.test/tour-steps/new');
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenLastCalledWith('https://x.test/tour-steps/new');
  });

  it('turns off Steps URL and HTML file until the tour is published', () => {
    render(<WebToursPage />);
    showDrafts([tour('a', 'Tour A')]);
    fireEvent.click(screen.getByRole('button', { name: 'Share Tour A' }));
    for (const name of [/Steps URL/, /HTML file/]) {
      const item = screen.getByRole('button', { name });
      expect(item).toBeDisabled();
      expect(item).toHaveTextContent('Publish the tour first.');
    }
  });

  it('downloads the published steps as an HTML file', async () => {
    h.published = new Map([
      [
        'a',
        {
          set: {
            surface: 'web',
            steps: [{ id: 'm1', message: true, label: 'Welcome', text: 'Hi' }],
          },
          publishedAt: 200,
        },
      ],
    ]);
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => {
      blobs.push(b);
      return 'blob:x';
    });
    URL.revokeObjectURL = vi.fn();
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);
    render(<WebToursPage />);
    showDrafts([tour('a', 'Tour A')]);
    fireEvent.click(screen.getByRole('button', { name: 'Share Tour A' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /HTML file/ }));
      await Promise.resolve();
    });
    expect(click).toHaveBeenCalledTimes(1);
    expect(click.mock.contexts[0]).toHaveProperty('download', 'tour-a.html');
    const html = await blobs[0].text();
    expect(html).toContain('<h1>Tour A</h1>');
    expect(html).toContain('Step 1: Welcome');
    expect(screen.getByRole('status')).toHaveTextContent(
      'HTML file downloaded.'
    );
    click.mockRestore();
  });

  it('renames a tour in place from the stored draft; Escape cancels', async () => {
    h.save.mockResolvedValue(undefined);
    h.load.mockResolvedValue(tour('a', 'Tour A', { webGoal: 'newer edit' }));
    render(<WebToursPage />);
    showDrafts([tour('a', 'Tour A')]);
    fireEvent.click(screen.getByRole('button', { name: 'Rename Tour A' }));
    const field = screen.getByRole('textbox', { name: 'Tour name' });
    fireEvent.change(field, { target: { value: 'Kept name' } });
    fireEvent.keyDown(field, { key: 'Escape' });
    expect(h.save).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Rename Tour A' }));
    const again = screen.getByRole('textbox', { name: 'Tour name' });
    fireEvent.change(again, { target: { value: '  New name ' } });
    await act(async () => {
      fireEvent.keyDown(again, { key: 'Enter' });
      await Promise.resolve();
    });
    expect(h.save).toHaveBeenCalledTimes(1);
    expect(h.save.mock.calls[0][0]).toMatchObject({
      id: 'a',
      title: 'New name',
      webGoal: 'newer edit',
    });
    expect(screen.queryByRole('textbox', { name: 'Tour name' })).toBeNull();
  });

  it('searches by name or website and filters by state', () => {
    h.published = new Map([
      ['b', { set: tour('b', 'Docs markdown'), publishedAt: 200 }],
    ]);
    render(<WebToursPage />);
    showDrafts([
      tour('a', 'Gmail filters'),
      tour('b', 'Docs markdown', { updatedAt: 150 }),
    ]);
    const search = screen.getByRole('searchbox', { name: 'Search web tours' });
    fireEvent.change(search, { target: { value: 'gmail' } });
    const visible = () =>
      screen.getAllByTestId('web-tour-row').map((r) => r.textContent ?? '');
    expect(visible()).toHaveLength(1);
    expect(visible()[0]).toContain('Gmail filters');
    fireEvent.change(search, { target: { value: 'example.com' } });
    expect(visible()).toHaveLength(2);
    fireEvent.change(search, { target: { value: '' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Show' }), {
      target: { value: 'published' },
    });
    expect(visible()).toHaveLength(1);
    expect(visible()[0]).toContain('Docs markdown');
    fireEvent.change(search, { target: { value: 'gmail' } });
    expect(screen.getByText('No tours match.')).toBeInTheDocument();
  });

  it('filters by website and author, sorts by name, and remembers the choices', () => {
    const sets = [
      tour('a', 'Zebra tour', {
        updatedAt: 300,
        authorUid: 'u1',
        authorName: 'Pat Lee',
      }),
      tour('b', 'Apple tour', {
        updatedAt: 200,
        authorUid: 'u2',
        authorName: 'Sam Roe',
        steps: [
          { id: 'b-s1', web: { urlPattern: 'https://docs.google.com/*' } },
        ] as never,
      }),
    ];
    const first = render(<WebToursPage />);
    showDrafts(sets);
    const visible = () =>
      screen.getAllByTestId('web-tour-row').map((r) => r.textContent ?? '');
    expect(visible()[0]).toContain('Zebra tour');
    fireEvent.change(screen.getByRole('combobox', { name: 'Sort' }), {
      target: { value: 'name' },
    });
    expect(visible()[0]).toContain('Apple tour');
    fireEvent.change(screen.getByRole('combobox', { name: 'Website' }), {
      target: { value: 'docs.google.com' },
    });
    expect(visible()).toHaveLength(1);
    expect(visible()[0]).toContain('Apple tour');
    fireEvent.change(screen.getByRole('combobox', { name: 'Author' }), {
      target: { value: 'u1' },
    });
    expect(screen.getByText('No tours match.')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Website' }), {
      target: { value: '' },
    });
    expect(visible()).toHaveLength(1);
    expect(visible()[0]).toContain('Zebra tour');
    fireEvent.change(
      screen.getByRole('searchbox', { name: 'Search web tours' }),
      { target: { value: 'sam roe' } }
    );
    expect(screen.getByText('No tours match.')).toBeInTheDocument();

    first.unmount();
    render(<WebToursPage />);
    showDrafts(sets);
    expect(
      screen.getByRole<HTMLSelectElement>('combobox', { name: 'Author' }).value
    ).toBe('u1');
    expect(
      screen.getByRole<HTMLSelectElement>('combobox', { name: 'Sort' }).value
    ).toBe('name');
    showDrafts([sets[1]]);
    expect(
      screen.getByRole<HTMLSelectElement>('combobox', { name: 'Author' }).value
    ).toBe('');
    expect(visible()).toHaveLength(1);
  });

  it('shows Fix issues for a failed check and opens the editor on the first bad step, ready to fix it', async () => {
    const set = tour('a', 'Tour A');
    const { targetsSignature } = await import('./webStepReview');
    const checked = {
      ...set,
      webTourChecked: {
        by: 'u',
        at: 1,
        sig: targetsSignature(set),
        results: { 'a-s1': 'none' as const },
      },
    };
    render(<WebToursPage />);
    showDrafts([checked]);
    fireEvent.click(screen.getByRole('button', { name: /Fix issues/ }));
    expect(await screen.findByTestId('editor')).toHaveTextContent(
      'a at a-s1 fixing'
    );
  });

  it('opens the tour named in ?edit-web-tour and takes it off the address', async () => {
    window.history.replaceState(null, '', '/web-tours?edit-web-tour=abc_1');
    h.load.mockResolvedValue(tour('abc_1', 'Linked'));
    render(<WebToursPage />);
    expect(await screen.findByTestId('editor')).toHaveTextContent('abc_1');
    expect(h.load).toHaveBeenCalledWith('abc_1');
    expect(window.location.search).toBe('');
  });

  it('opens at the step named in ?step and takes both off the address', async () => {
    window.history.replaceState(
      null,
      '',
      '/web-tours?edit-web-tour=abc_1&step=s-2'
    );
    h.load.mockResolvedValue(tour('abc_1', 'Linked'));
    render(<WebToursPage />);
    expect(await screen.findByTestId('editor')).toHaveTextContent(
      'abc_1 at s-2'
    );
    expect(window.location.search).toBe('');
  });

  it('ignores a malformed ?edit-web-tour id', () => {
    window.history.replaceState(null, '', '/web-tours?edit-web-tour=a%2Fb');
    render(<WebToursPage />);
    expect(h.load).not.toHaveBeenCalled();
    expect(window.location.search).toBe('');
  });
});

describe('WebToursPage in the page frame', () => {
  const renderFramed = () =>
    render(
      <AuthContext.Provider
        value={
          {
            user: { uid: 'u1', email: 'admin@example.com' },
            isAdmin: true,
            canAccessFeature: (id: string) => id === 'page-frame',
          } as unknown as AuthContextType
        }
      >
        <WebToursPage />
      </AuthContext.Provider>
    );

  beforeEach(() => {
    h.onDrafts = null;
    h.onDraftsError = null;
    h.create.mockReset();
    h.published = new Map();
    fresh.articles = null;
    window.history.replaceState(null, '', '/web-tours');
    localStorage.clear();
  });

  it('has a way back and keeps the toolbar in place while tours load', () => {
    renderFramed();
    expect(
      screen.getByRole('button', { name: 'Back to board' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('status', { name: 'Loading web tours' })
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Search web tours')).toBeInTheDocument();
    showDrafts([tour('a', 'Alpha'), tour('b', 'Beta')]);
    expect(
      screen.queryByRole('status', { name: 'Loading web tours' })
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Search web tours'), {
      target: { value: 'beta' },
    });
    const rows = screen.getAllByTestId('web-tour-row');
    expect(rows.filter((r) => !r.hidden)).toHaveLength(1);
  });

  it('drops the search and filters when there are no tours', () => {
    renderFramed();
    showDrafts([]);
    expect(screen.getByText('No web tours yet')).toBeInTheDocument();
    expect(screen.queryByLabelText('Search web tours')).not.toBeInTheDocument();
  });

  it('says so when the list fails and still offers New web tour', async () => {
    h.create.mockResolvedValue(tour('new', ''));
    renderFramed();
    act(() => h.onDraftsError?.());
    expect(screen.getByRole('alert')).toHaveTextContent(
      "Web tours couldn't load."
    );
    fireEvent.click(screen.getByRole('button', { name: 'New web tour' }));
    expect(await screen.findByTestId('editor')).toHaveTextContent('new');
  });

  const summary = (v: number, misses: number) => ({
    v,
    runs: 3,
    done: 1,
    steps: { 'a-s1': { misses, weak: 0 } },
  });
  const publishedTour = () =>
    new Map([['a', { set: tour('a', 'Tour A'), publishedAt: 200 }]]);

  it('counts the tours that need fixes from their summaries', () => {
    h.published = publishedTour();
    h.health.set('a', summary(200, 2));
    render(<WebToursPage />);
    showDrafts([tour('a', 'Tour A'), tour('b', 'Tour B')]);
    expect(
      screen.getByRole('button', { name: 'Fix issues in Tour A' })
    ).toBeVisible();
    expect(h.runs).not.toHaveBeenCalled();
    expect(
      screen.getByRole('option', { name: 'Needs fixes (1)' })
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Show'), {
      target: { value: 'issues' },
    });
    expect(screen.getAllByTestId('web-tour-row')).toHaveLength(1);
  });

  it('ignores a summary of an earlier version', () => {
    h.published = publishedTour();
    h.health.set('a', summary(100, 2));
    render(<WebToursPage />);
    showDrafts([tour('a', 'Tour A')]);
    expect(screen.getByTestId('web-tour-row')).toHaveTextContent('Published');
    expect(
      screen.getByRole('option', { name: 'Needs fixes' })
    ).toBeInTheDocument();
  });

  it('reads the runs when a tour has no summary, claiming nothing until then', async () => {
    h.published = publishedTour();
    h.health.set('a', null);
    const run = { v: 200, surface: 'web', done: false, misses: ['a-s1'] };
    let finish: (runs: unknown[]) => void = () => undefined;
    h.runs.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    render(<WebToursPage />);
    showDrafts([tour('a', 'Tour A')]);
    expect(
      screen.queryByRole('button', { name: /is published|Fix issues/ })
    ).toBeNull();
    await act(async () => {
      finish([run, run]);
      await Promise.resolve();
    });
    expect(
      screen.getByRole('button', { name: 'Fix issues in Tour A' })
    ).toBeVisible();
    expect(h.runs).toHaveBeenCalledTimes(1);
  });

  it('shows Published when a tour has no summary and its runs fail to load', async () => {
    h.published = publishedTour();
    h.health.set('a', null);
    h.runs.mockRejectedValue(new Error('offline'));
    render(<WebToursPage />);
    await act(async () => {
      showDrafts([tour('a', 'Tour A')]);
      await Promise.resolve();
    });
    expect(
      screen.getByRole('button', {
        name: 'Tour A is published. Check it again',
      })
    ).toHaveTextContent('Published');
  });
});
