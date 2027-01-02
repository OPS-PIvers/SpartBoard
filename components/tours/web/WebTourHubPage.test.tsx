import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { ExtensionStatus, WebTourPortEvent } from './extensionClient';
import type { TourRun } from '@/components/tours/tourRuns';
import { WebTourHubPage } from './WebTourHubPage';

interface Hoisted {
  auth: {
    user: { uid: string } | null;
    loading: boolean;
    globalPermissionsLoaded: boolean;
    isAdmin: boolean | null;
    canAccessFeature: (id: string) => boolean;
  };
  published: unknown;
  pictures: Map<string, unknown>;
  loadPicturesOverride?: (
    onPicture?: (id: string, pic: unknown) => void
  ) => Promise<Map<string, unknown>>;
  ping: ExtensionStatus;
  start: Mock<(...args: unknown[]) => Promise<unknown>>;
  open: Mock<(...args: unknown[]) => Promise<unknown>>;
  saved: Mock<(...args: unknown[]) => Promise<unknown>>;
  update: Mock<() => Promise<unknown>>;
  onEvent: ((e: WebTourPortEvent) => void) | null;
  onGone: (() => void) | null;
  watches: number;
  log: Record<
    'update' | 'match' | 'miss' | 'suggest' | 'picture' | 'end' | 'flush',
    Mock
  >;
  upload: Mock;
  realLog: boolean;
  write: Mock;
  startLog: Mock;
}

const h = vi.hoisted((): Hoisted => ({
  auth: {
    user: { uid: 'u1' },
    loading: false,
    globalPermissionsLoaded: true,
    isAdmin: false,
    canAccessFeature: () => true,
  },
  published: null,
  pictures: new Map(),
  ping: { kind: 'none' },
  start: vi.fn(),
  open: vi.fn(),
  saved: vi.fn(),
  update: vi.fn(),
  onEvent: null,
  onGone: null,
  watches: 0,
  log: {
    update: vi.fn(),
    match: vi.fn(),
    miss: vi.fn(),
    suggest: vi.fn(),
    picture: vi.fn(),
    end: vi.fn(),
    flush: vi.fn(),
  },
  startLog: vi.fn(),
  upload: vi.fn(),
  realLog: false,
  write: vi.fn(() => Promise.resolve()),
}));

vi.mock('@/context/useAuth', () => ({ useAuth: () => h.auth }));
vi.mock('@/components/auth/SignInPage', () => ({
  SignInPage: () => <div>sign in</div>,
}));
vi.mock('@/components/tours/publishedTours', () => ({
  loadPublishedTour: () => Promise.resolve(h.published),
}));
vi.mock('@/components/tours/tourRuns', async (orig) => {
  const actual = await orig<typeof import('@/components/tours/tourRuns')>();
  return {
    ...actual,
    writeTourRun: (...args: unknown[]) => h.write(...args) as unknown,
    startTourRunLog: (...args: Parameters<typeof actual.startTourRunLog>) => {
      h.startLog(...args);
      return h.realLog ? actual.startTourRunLog(...args) : h.log;
    },
  };
});
vi.mock('./intakeSave', () => ({
  uploadCapturedPicture: (...args: unknown[]) => h.upload(...args) as unknown,
}));
vi.mock('./webTourHub', async (orig) => ({
  ...(await orig<typeof import('./webTourHub')>()),
  loadPictures: (
    _setId: string,
    _steps: unknown,
    _read: unknown,
    onPicture?: (id: string, pic: unknown) => void
  ) =>
    h.loadPicturesOverride?.(onPicture) ??
    Promise.resolve(h.pictures).then((map) => {
      map.forEach((pic, id) => onPicture?.(id, pic));
      return map;
    }),
}));
const link = vi.hoisted(() => ({
  setId: vi.fn<(t: string) => Promise<string | null>>(),
}));
vi.mock('./publicLinkStart', () => ({
  setIdForPublicLink: (t: string) => link.setId(t),
}));
vi.mock('./extensionClient', async (orig) => ({
  ...(await orig<typeof import('./extensionClient')>()),
  pingExtension: () => Promise.resolve(h.ping),
  startWebTour: (...args: unknown[]) => h.start(...args),
  openWebTour: (...args: unknown[]) => h.open(...args),
  savedWebTourStep: (...args: unknown[]) => h.saved(...args),
  updateExtension: () => h.update(),
  watchWebTour: (
    _id: string,
    onEvent: (e: WebTourPortEvent) => void,
    onGone: () => void
  ) => {
    h.onEvent = onEvent;
    h.onGone = onGone;
    h.watches++;
    return () => undefined;
  },
}));

const webTour = (surface: 'web' | 'spartboard' = 'web') => ({
  publishedAt: 42,
  publishedBy: 'admin',
  set: {
    id: 's1',
    title: 'Post a Schoology update',
    surface,
    steps: [
      {
        id: 'a',
        label: 'Open the course',
        text: 'Pick your course.',
        web: {
          urlPattern: 'https://app.schoology.com/home',
          locator: { role: 'link', name: 'Courses' },
          action: 'click',
        },
      },
      {
        id: 'b',
        label: 'Post',
        text: '',
        web: {
          urlPattern: 'https://app.schoology.com/course/*/updates',
          locator: { text: 'Post' },
          action: 'click',
        },
      },
    ],
  },
});

beforeEach(() => {
  window.history.replaceState(null, '', '/tour/s1');
  h.auth.user = { uid: 'u1' };
  h.auth.canAccessFeature = () => true;
  h.published = webTour();
  h.pictures = new Map();
  h.loadPicturesOverride = undefined;
  h.ping = { kind: 'none' };
  h.start.mockReset();
  h.open.mockReset();
  h.saved.mockReset().mockResolvedValue(null);
  h.update.mockReset();
  h.startLog.mockReset();
  h.upload.mockReset();
  h.write.mockClear();
  h.realLog = false;
  h.auth.isAdmin = false;
  Object.values(h.log).forEach((fn) => fn.mockReset());
  h.onEvent = null;
  h.onGone = null;
  h.watches = 0;
  window.sessionStorage.clear();
});

describe('WebTourHubPage with an extension that opens tours itself (H4)', () => {
  const staff8: ExtensionStatus = {
    kind: 'ready',
    protocol: 8,
    version: '0.1.13',
    profile: 'staff',
  };

  it('opens the tour without asking for Spartboard sign-in', async () => {
    h.auth.user = null;
    h.ping = staff8;
    h.open.mockResolvedValue({ ok: true, tabId: 7 });
    render(<WebTourHubPage />);
    expect(
      await screen.findByText('Your tour is open in the other tab')
    ).toBeTruthy();
    expect(h.open).toHaveBeenCalledWith('s1');
    expect(h.start).not.toHaveBeenCalled();
    expect(screen.queryByText('sign in')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
    await waitFor(() => expect(h.open).toHaveBeenCalledTimes(2));
  });

  it('says so when Start again fails', async () => {
    h.ping = staff8;
    h.open
      .mockResolvedValueOnce({ ok: true, tabId: 7 })
      .mockResolvedValueOnce({ ok: false, error: 'unavailable' });
    render(<WebTourHubPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Start over' }));
    expect(
      await screen.findByText("The tour couldn't start. Try again.")
    ).toBeTruthy();
  });

  it("falls back to sign-in and the handoff when the extension can't load the tour", async () => {
    h.auth.user = null;
    h.ping = staff8;
    h.open.mockResolvedValue({ ok: false, error: 'unavailable' });
    render(<WebTourHubPage />);
    expect(await screen.findByText('sign in')).toBeTruthy();
  });

  it.each(['refused', 'unsupported', 'invalid', 'no-reply'])(
    'falls back to the signed-in page when opening answers %s',
    async (error) => {
      h.auth.user = null;
      h.ping = staff8;
      h.open.mockResolvedValue({ ok: false, error });
      render(<WebTourHubPage />);
      expect(await screen.findByText('sign in')).toBeTruthy();
    }
  );

  it('shows the step the tour is on, and where it ended', async () => {
    h.auth.user = null;
    h.ping = staff8;
    h.open.mockResolvedValue({ ok: true, tabId: 7 });
    render(<WebTourHubPage />);
    await screen.findByText('Your tour is open in the other tab');
    await waitFor(() => expect(h.onEvent).not.toBeNull());
    const step = (stepIndex: number) =>
      act(() => {
        h.onEvent?.({
          type: 'web-tour/step',
          setId: 's1',
          stepIndex,
          stepId: 's',
          match: 'role',
        });
      });
    step(8);
    expect(screen.getByText('Step 9')).toBeTruthy();
    act(() => {
      h.onEvent?.({ type: 'web-tour/closed', setId: 's1', stepIndex: 8 });
    });
    expect(screen.getByRole('heading').textContent).toBe(
      "The tour's tab was closed."
    );
    expect(screen.getByText('Step 9')).toBeTruthy();
    act(() => {
      h.onEvent?.({ type: 'web-tour/exit', setId: 's1', stepIndex: 2 });
    });
    expect(screen.getByRole('heading').textContent).toBe('You left the tour.');
    act(() => {
      h.onEvent?.({ type: 'web-tour/done', setId: 's1' });
    });
    expect(screen.getByRole('heading').textContent).toBe(
      'You finished this tour.'
    );
    expect(screen.queryByText(/^Step \d/)).toBeNull();
    expect(h.startLog).not.toHaveBeenCalled();
  });

  it('clears the old progress on Start over, and keeps it when that fails', async () => {
    h.ping = staff8;
    h.open
      .mockResolvedValueOnce({ ok: true, tabId: 7 })
      .mockResolvedValueOnce({ ok: false, error: 'unavailable' })
      .mockResolvedValueOnce({ ok: true, tabId: 8 });
    render(<WebTourHubPage />);
    await screen.findByText('Your tour is open in the other tab');
    await waitFor(() => expect(h.onEvent).not.toBeNull());
    act(() => {
      h.onEvent?.({ type: 'web-tour/closed', setId: 's1', stepIndex: 1 });
    });
    const startOver = () =>
      act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
        await Promise.resolve();
      });
    await startOver();
    expect(
      screen.getByText("The tour couldn't start. Try again.")
    ).toBeTruthy();
    expect(await screen.findByText('Step 2')).toBeTruthy();
    await startOver();
    expect(screen.queryByText('Step 2')).toBeNull();
    expect(screen.getByRole('heading').textContent).toBe(
      'Your tour is open in the other tab'
    );
  });

  const oldRunEnds: [WebTourPortEvent, string][] = [
    [{ type: 'web-tour/done', setId: 's1' }, 'You finished this tour.'],
    [
      { type: 'web-tour/exit', setId: 's1', stepIndex: 8 },
      'You left the tour.',
    ],
    [
      { type: 'web-tour/closed', setId: 's1', stepIndex: 8 },
      "The tour's tab was closed.",
    ],
  ];
  const startOverPending = async () => {
    h.ping = staff8;
    let release: (r: unknown) => void = () => undefined;
    h.open
      .mockResolvedValueOnce({ ok: true, tabId: 7 })
      .mockReturnValueOnce(new Promise((r) => (release = r)));
    render(<WebTourHubPage />);
    const startOver = await screen.findByRole('button', { name: 'Start over' });
    await waitFor(() => expect(h.onEvent).not.toBeNull());
    fireEvent.click(startOver);
    return (result: unknown) =>
      act(async () => {
        release(result);
        await Promise.resolve();
      });
  };

  it.each(oldRunEnds)(
    "drops the old run's %o once Start over opens the new one",
    async (event) => {
      const settle = await startOverPending();
      act(() => {
        h.onEvent?.(event);
      });
      expect(h.watches).toBe(1);
      await settle({ ok: true, tabId: 8 });
      expect(h.watches).toBe(2);
      expect(screen.getByRole('heading').textContent).toBe(
        'Your tour is open in the other tab'
      );
      expect(screen.queryByText(/^Step \d/)).toBeNull();
    }
  );

  it.each(oldRunEnds)(
    "keeps the old run's %o when Start over fails",
    async (event, heading) => {
      const settle = await startOverPending();
      act(() => {
        h.onEvent?.(event);
      });
      expect(h.watches).toBe(1);
      await settle({ ok: false, error: 'unavailable' });
      expect(screen.getByRole('heading').textContent).toBe(heading);
      expect(
        screen.getByText("The tour couldn't start. Try again.")
      ).toBeTruthy();
    }
  );

  it('keeps listening past five drops before the first step, but not forever', async () => {
    h.ping = staff8;
    h.open.mockResolvedValue({ ok: true, tabId: 7 });
    render(<WebTourHubPage />);
    await screen.findByText('Your tour is open in the other tab');
    await waitFor(() => expect(h.watches).toBe(1));
    vi.useFakeTimers();
    try {
      const drop = () =>
        act(() => {
          h.onGone?.();
          vi.advanceTimersByTime(2000);
        });
      for (let i = 0; i < 6; i++) drop();
      expect(h.watches).toBe(7);
      for (let i = 0; i < 200; i++) drop();
      expect(h.watches).toBe(61);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the old flow for a 0.1.12 extension', async () => {
    h.ping = { ...staff8, protocol: 7, version: '0.1.12' };
    render(<WebTourHubPage />);
    expect(
      await screen.findByRole('button', { name: /Start tour/ })
    ).toBeTruthy();
    expect(h.open).not.toHaveBeenCalled();
  });

  it('never opens for a non-staff profile', async () => {
    h.ping = { ...staff8, profile: 'other' };
    render(<WebTourHubPage />);
    expect(await screen.findByText('Post a Schoology update')).toBeTruthy();
    expect(h.open).not.toHaveBeenCalled();
  });
});

describe('WebTourHubPage with an extension that keeps the step (protocol 25)', () => {
  const saved = { stepIndex: 8, steps: 14, resumeAt: 6 };
  const opened = { ok: true, tabId: 7, title: 'Post grades', steps: 14 };
  const refused = (why: string) => ({ ok: false, error: 'unavailable', why });
  const heading = () => screen.getByRole('heading').textContent;
  const post = async (event: WebTourPortEvent) => {
    await waitFor(() => expect(h.onEvent).not.toBeNull());
    await act(async () => {
      h.onEvent?.(event);
      await Promise.resolve();
    });
  };
  const press = (name: string) =>
    act(async () => {
      fireEvent.click(screen.getByRole('button', { name }));
      await Promise.resolve();
    });
  const step: WebTourPortEvent = {
    type: 'web-tour/step',
    setId: 's1',
    stepIndex: 6,
    stepId: 's',
    match: 'role',
  };

  beforeEach(() => {
    h.auth.user = null;
    h.ping = {
      kind: 'ready',
      protocol: 25,
      version: '0.1.107',
      profile: 'staff',
    };
    h.open.mockResolvedValue(opened);
  });

  it('opens the tour when no step is saved, and shows its title and step count', async () => {
    render(<WebTourHubPage />);
    await screen.findByText('Your tour is open in the other tab');
    expect(h.saved).toHaveBeenCalledWith('s1', 25);
    expect(h.open.mock.calls).toEqual([['s1']]);
    expect(heading()).toBe('Post grades');
    await waitFor(() => expect(document.title).toBe('Post grades'));
    await post(step);
    expect(screen.getByText('Step 7 of 14')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Resume/ })).toBeNull();
  });

  it('opens nothing while a step is saved, then resumes with that step', async () => {
    h.saved.mockResolvedValue(saved);
    render(<WebTourHubPage />);
    await screen.findByRole('button', { name: 'Resume at step 7' });
    expect(heading()).toBe('Step 9 of 14');
    expect(h.open).not.toHaveBeenCalled();
    await press('Resume at step 7');
    expect(h.open.mock.calls).toEqual([['s1', 8]]);
    expect(screen.getByText('Your tour is open in the other tab')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Resume/ })).toBeNull();
  });

  it('starts over from step 1 without the saved step', async () => {
    h.saved.mockResolvedValue(saved);
    render(<WebTourHubPage />);
    await screen.findByRole('button', { name: 'Resume at step 7' });
    await press('Start over');
    expect(h.open.mock.calls).toEqual([['s1', undefined]]);
  });

  it('follows a tour that is still playing after a reload', async () => {
    h.saved.mockResolvedValue(saved);
    render(<WebTourHubPage />);
    await screen.findByRole('button', { name: 'Resume at step 7' });
    await post(step);
    expect(heading()).toBe('Your tour is open in the other tab');
    expect(screen.getByText('Step 7 of 14')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Resume/ })).toBeNull();
  });

  it.each(['web-tour/closed', 'web-tour/exit'] as const)(
    'offers Resume after %s, and not once the tour is finished',
    async (type) => {
      h.saved.mockResolvedValueOnce(null).mockResolvedValue(saved);
      render(<WebTourHubPage />);
      await screen.findByText('Your tour is open in the other tab');
      await post(step);
      await post({ type, setId: 's1', stepIndex: 8 });
      expect(
        screen.getByRole('button', { name: 'Resume at step 7' })
      ).toBeTruthy();
      expect(screen.getByText('Step 9 of 14')).toBeTruthy();
      await post({ type: 'web-tour/done', setId: 's1' });
      expect(screen.queryByRole('button', { name: /^Resume/ })).toBeNull();
    }
  );

  it('keeps Resume when resuming fails without a reason', async () => {
    h.saved.mockResolvedValue(saved);
    h.open.mockResolvedValue({ ok: false, error: 'no-reply' });
    render(<WebTourHubPage />);
    await screen.findByRole('button', { name: 'Resume at step 7' });
    await press('Resume at step 7');
    expect(
      screen.getByText("The tour couldn't start. Try again.")
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Resume at step 7' })
    ).toBeTruthy();
  });

  it.each([
    ['not-found', "This tour isn't available"],
    ['no-access', "Web tours aren't available for your account yet."],
    [
      'signed-out',
      'Sign in to Chrome with your Orono account to play this tour.',
    ],
    ['not-set-up', "Web tours aren't set up yet."],
    ['offline', "The tour couldn't open. Check your connection and try again."],
  ])('says why a tour was refused: %s', async (why, text) => {
    h.open.mockResolvedValue(refused(why));
    render(<WebTourHubPage />);
    expect((await screen.findByRole('heading')).textContent).toBe(text);
    expect(!!screen.queryByRole('button', { name: 'Try again' })).toBe(
      why === 'offline'
    );
    expect(screen.queryByText('sign in')).toBeNull();
  });

  it('tries the same step again after losing the connection', async () => {
    h.saved.mockResolvedValue(saved);
    h.open.mockResolvedValueOnce(refused('offline'));
    render(<WebTourHubPage />);
    await screen.findByRole('button', { name: 'Resume at step 7' });
    await press('Resume at step 7');
    await press('Try again');
    expect(h.open.mock.calls).toEqual([
      ['s1', 8],
      ['s1', 8],
    ]);
    expect(heading()).toBe('Post grades');
  });

  it('offers the update a tour needs, then checks the extension again', async () => {
    h.open.mockResolvedValueOnce(refused('needs-update'));
    h.update.mockResolvedValue('available');
    render(<WebTourHubPage />);
    const update = await screen.findByRole('button', { name: 'Update now' });
    vi.useFakeTimers();
    try {
      await act(async () => {
        fireEvent.click(update);
        await vi.advanceTimersByTimeAsync(3000);
      });
    } finally {
      vi.useRealTimers();
    }
    await waitFor(() => expect(h.open).toHaveBeenCalledTimes(2));
    expect(heading()).toBe('Post grades');
  });
});

describe('WebTourHubPage', () => {
  it('asks a signed-out visitor to sign in', async () => {
    h.auth.user = null;
    render(<WebTourHubPage />);
    expect(await screen.findByText('sign in')).toBeTruthy();
  });

  it('is unavailable when the flag is off', async () => {
    h.auth.canAccessFeature = () => false;
    render(<WebTourHubPage />);
    expect(await screen.findByText("This tour isn't available")).toBeTruthy();
  });

  it('is unavailable for a Spartboard tour or a missing one', async () => {
    h.published = webTour('spartboard');
    const { unmount } = render(<WebTourHubPage />);
    expect(await screen.findByText("This tour isn't available")).toBeTruthy();
    unmount();
    h.published = null;
    render(<WebTourHubPage />);
    expect(await screen.findByText("This tour isn't available")).toBeTruthy();
  });

  it('shows the steps and a site link without the extension', async () => {
    vi.stubEnv('VITE_SPART_EXTENSION_ID', '');
    render(<WebTourHubPage />);
    expect(await screen.findByText('Post a Schoology update')).toBeTruthy();
    expect(
      await screen.findByText(
        'Add the Spartboard Chrome extension so this tour can point to each step on the site. For now, follow the pictures below.'
      )
    ).toBeTruthy();
    expect(screen.getByText('Open the course')).toBeTruthy();
    expect(screen.getByRole('link').getAttribute('href')).toBe(
      'https://app.schoology.com/home'
    );
    expect(screen.queryByText('Start tour')).toBeNull();
  });

  it('reads the steps as an article, with a Walk through, in place of the plain list', async () => {
    h.ping = { kind: 'none' };
    render(<WebTourHubPage />);
    expect(await screen.findByTestId('steps-article')).toBeTruthy();
    expect(screen.getByText('Step 1')).toBeTruthy();
    expect(screen.getByText('Pick your course.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Walk through' }));
    expect(screen.getByTestId('steps-walkthrough')).toBeTruthy();
    expect(screen.getByText('Step 1 of 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Steps' }));
    expect(screen.getByTestId('steps-article')).toBeTruthy();
  });

  it('lists Message steps and the site change in the Steps view, and counts them', async () => {
    h.ping = { kind: 'none' };
    const tour = webTour();
    tour.set.steps = [
      {
        id: 'm1',
        label: 'Welcome',
        text: 'We start on Schoology.',
        message: true,
      },
      tour.set.steps[0],
      {
        id: 'm2',
        label: 'Over to Claude',
        text: 'Next we switch.',
        message: true,
      },
      {
        id: 'c',
        label: 'Upload',
        text: '',
        web: {
          urlPattern: 'https://claude.ai/customize',
          locator: { text: 'Upload' },
          action: 'click',
        },
      },
    ] as unknown as typeof tour.set.steps;
    h.published = tour;
    render(<WebTourHubPage />);
    expect(await screen.findAllByTestId('steps-article-step')).toHaveLength(4);
    expect(screen.getByText('We start on Schoology.')).toBeTruthy();
    expect(screen.getByText('Next we switch.')).toBeTruthy();
    expect(screen.getByTestId('steps-site-switch').textContent).toBe(
      'Continue on claude.ai'
    );
  });

  it('shows a step picture it loaded, and says so when one did not load', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:picture');
    URL.revokeObjectURL = vi.fn();
    const tour = webTour();
    tour.set.steps[0].web = {
      ...tour.set.steps[0].web,
      picture: { path: 'web_tour_pictures/s1/a.png', w: 800, h: 450 },
    } as never;
    tour.set.steps[1].web = {
      ...tour.set.steps[1].web,
      picture: { path: 'web_tour_pictures/s1/b.png', w: 800, h: 450 },
    } as never;
    h.published = tour;
    h.pictures = new Map([
      ['a', { mime: 'image/png', bytes: new Uint8Array([1]), w: 800, h: 450 }],
    ]);
    render(<WebTourHubPage />);
    const img = await screen.findByAltText('Picture of step 1');
    expect(img.getAttribute('src')).toBe('blob:picture');
    expect(await screen.findByText("The picture couldn't load")).toBeTruthy();
  });

  it('shows each step picture as it arrives, before the rest have loaded', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:picture');
    URL.revokeObjectURL = vi.fn();
    const tour = webTour();
    tour.set.steps[0].web = {
      ...tour.set.steps[0].web,
      picture: { path: 'web_tour_pictures/s1/a.png', w: 800, h: 450 },
    } as never;
    tour.set.steps[1].web = {
      ...tour.set.steps[1].web,
      picture: { path: 'web_tour_pictures/s1/b.png', w: 800, h: 450 },
    } as never;
    h.published = tour;
    h.loadPicturesOverride = (onPicture) => {
      onPicture?.('a', {
        mime: 'image/png',
        bytes: new Uint8Array([1]),
        w: 800,
        h: 450,
      });
      return new Promise(() => undefined);
    };
    render(<WebTourHubPage />);
    const img = await screen.findByAltText('Picture of step 1');
    expect(img.getAttribute('src')).toBe('blob:picture');
    const states = screen
      .getAllByTestId('step-picture')
      .map((el) => el.getAttribute('data-state'));
    expect(states).toEqual(['ready', 'loading']);
  });

  it('keeps the progress list, not the Steps view, once the extension can play the tour', async () => {
    h.ping = { kind: 'ready', protocol: 2, version: '1', profile: 'staff' };
    render(<WebTourHubPage />);
    expect(await screen.findByText('Start tour')).toBeTruthy();
    expect(screen.queryByTestId('steps-article')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Walk through' })).toBeNull();
  });

  it('offers the extension from its store listing when it is missing', async () => {
    vi.stubEnv('VITE_SPART_EXTENSION_ID', 'abcdefghijklmnopabcdefghijklmnop');
    render(<WebTourHubPage />);
    const get = await screen.findByRole('link', {
      name: 'Get the Spartboard extension',
    });
    expect(get.getAttribute('href')).toBe(
      'https://chromewebstore.google.com/detail/abcdefghijklmnopabcdefghijklmnop'
    );
    vi.unstubAllEnvs();
  });

  it('tells a non-staff Chrome profile why the tour will not play', async () => {
    h.ping = { kind: 'ready', protocol: 2, version: '1', profile: 'other' };
    render(<WebTourHubPage />);
    expect(
      await screen.findByText(
        'This tour plays only in a Chrome profile signed in with your Orono staff account. For now, follow the pictures below.'
      )
    ).toBeTruthy();
  });

  it('asks for an update when the extension is too old', async () => {
    h.ping = { kind: 'ready', protocol: 1, version: '1', profile: 'staff' };
    render(<WebTourHubPage />);
    expect(
      await screen.findByText(
        'Your Spartboard extension needs an update to play this tour. For now, follow the pictures below.'
      )
    ).toBeTruthy();
  });

  it('hands the tour over, logs the run and offers resume after the tab closes', async () => {
    h.ping = { kind: 'ready', protocol: 2, version: '1', profile: 'staff' };
    h.start.mockResolvedValue({ ok: true, tabId: 7 });
    render(<WebTourHubPage />);
    const start = await screen.findByRole('button', { name: /Start tour/ });
    await act(async () => {
      fireEvent.click(start);
      await Promise.resolve();
    });
    expect(h.start).toHaveBeenCalledWith(
      expect.objectContaining({ setId: 's1', version: 42 }),
      'https://app.schoology.com/home',
      0
    );
    expect(h.startLog).toHaveBeenCalledWith(
      's1',
      'u1',
      { v: 42, furthest: 0, surface: 'web', from: undefined, admin: false },
      expect.any(Function)
    );
    expect(
      screen.getByText(
        'The tour is open in another tab. Your progress shows here.'
      )
    ).toBeTruthy();

    act(() => {
      h.onEvent?.({
        type: 'web-tour/step',
        setId: 's1',
        stepIndex: 1,
        stepId: 'b',
        match: 'text',
      });
    });
    expect(h.log.update).toHaveBeenCalledWith({ furthest: 1 });
    expect(h.log.match).toHaveBeenCalledWith('b', 'text');

    act(() => {
      h.onEvent?.({
        type: 'web-tour/suggest',
        setId: 's1',
        stepIndex: 1,
        stepId: 'b',
        locator: { role: 'button', name: 'Post to kid@school.org' },
      });
    });
    expect(h.log.suggest).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(h.log.suggest.mock.calls[0])).not.toContain(
      'kid@school.org'
    );

    act(() => {
      h.onEvent?.({ type: 'web-tour/closed', setId: 's1', stepIndex: 1 });
    });
    expect(h.log.flush).toHaveBeenCalled();
    expect(h.log.end).not.toHaveBeenCalled();
    const resume = screen.getByRole('button', { name: /Resume at step/ });
    await act(async () => {
      fireEvent.click(resume);
      await Promise.resolve();
    });
    expect(h.start).toHaveBeenLastCalledWith(
      expect.anything(),
      'https://app.schoology.com/',
      1
    );
    expect(h.startLog).toHaveBeenCalledTimes(1);

    act(() => {
      h.onEvent?.({ type: 'web-tour/done', setId: 's1' });
    });
    expect(h.log.end).toHaveBeenCalledWith({ done: true });
    expect(screen.getByText('You finished this tour.')).toBeTruthy();
  });

  const uploaded = { path: 'web_tour_pictures/s1/x.jpg', w: 4, h: 2 };
  const captured = {
    dataUrl: 'data:image/jpeg;base64,AAAA',
    w: 4,
    h: 2,
    target: { x: 0, y: 0, w: 1, h: 1 },
  };
  const playWithPicture = async (
    isAdmin: boolean,
    protocol: number,
    before?: WebTourPortEvent
  ) => {
    h.auth.isAdmin = isAdmin;
    h.ping = { kind: 'ready', protocol, version: '1', profile: 'staff' };
    h.open.mockResolvedValue({ ok: false, error: 'unavailable' });
    h.start.mockResolvedValue({ ok: true, tabId: 7 });
    h.upload.mockResolvedValue(uploaded);
    render(<WebTourHubPage />);
    const start = await screen.findByRole('button', { name: /Start tour/ });
    await act(async () => {
      fireEvent.click(start);
      await Promise.resolve();
    });
    await act(async () => {
      if (before) h.onEvent?.(before);
      h.onEvent?.({
        type: 'web-tour/suggest',
        setId: 's1',
        stepIndex: 1,
        stepId: 'b',
        locator: { role: 'button', css: '#post' },
        picture: captured,
      });
      await Promise.resolve();
    });
    return h.start.mock.calls[0][0];
  };

  it("saves a fresh picture with the fix on an admin's own run (AB-699)", async () => {
    expect(await playWithPicture(true, 24)).toMatchObject({ adminRun: true });
    expect(h.upload).toHaveBeenCalledWith(captured, 's1');
    await waitFor(() =>
      expect(h.log.picture).toHaveBeenCalledWith('b', expect.any(String), {
        ...uploaded,
        handBlurred: false,
      })
    );
  });

  it('still saves the picture when the tour finished first', async () => {
    await playWithPicture(true, 24, { type: 'web-tour/done', setId: 's1' });
    await waitFor(() => expect(h.log.picture).toHaveBeenCalledTimes(1));
  });

  it("never asks for, uploads or saves a picture on a teacher's run", async () => {
    expect(await playWithPicture(false, 24)).not.toHaveProperty('adminRun');
    expect(h.log.suggest).not.toHaveBeenCalled();
    expect(h.upload).not.toHaveBeenCalled();
    expect(h.log.picture).not.toHaveBeenCalled();
  });

  it('never puts an older fix back when its picture arrives late', async () => {
    h.realLog = true;
    h.auth.isAdmin = true;
    h.ping = { kind: 'ready', protocol: 24, version: '1', profile: 'staff' };
    h.open.mockResolvedValue({ ok: false, error: 'unavailable' });
    h.start.mockResolvedValue({ ok: true, tabId: 7 });
    h.upload.mockResolvedValue(uploaded);
    render(<WebTourHubPage />);
    const start = await screen.findByRole('button', { name: /Start tour/ });
    await act(async () => {
      fireEvent.click(start);
      await Promise.resolve();
    });
    const suggest = (css: string, picture?: typeof captured) =>
      h.onEvent?.({
        type: 'web-tour/suggest',
        setId: 's1',
        stepIndex: 1,
        stepId: 'b',
        locator: { role: 'button', css },
        ...(picture ? { picture } : {}),
      });
    await act(async () => {
      h.onEvent?.({
        type: 'web-tour/step',
        setId: 's1',
        stepIndex: 1,
        stepId: 'b',
        match: 'score',
      });
      suggest('#older');
      suggest('#newer');
      suggest('#older', captured);
      await Promise.resolve();
    });
    await act(async () => {
      h.onEvent?.({ type: 'web-tour/done', setId: 's1' });
      await Promise.resolve();
    });
    const run = h.write.mock.calls.at(-1)?.[2] as TourRun;
    expect(run.fixes?.b).toMatchObject({ css: '#newer' });
    expect(run).not.toHaveProperty('pictures');
  });

  it('starts an older extension with the message it knows', async () => {
    expect(await playWithPicture(true, 23)).not.toHaveProperty('adminRun');
  });

  it('says so when the extension refuses the tour', async () => {
    h.ping = { kind: 'ready', protocol: 2, version: '1', profile: 'staff' };
    h.start.mockResolvedValue({ ok: false, error: 'refused' });
    render(<WebTourHubPage />);
    const start = await screen.findByRole('button', { name: /Start tour/ });
    await act(async () => {
      fireEvent.click(start);
      await Promise.resolve();
    });
    expect(
      screen.getByText("The tour couldn't start. Try again.")
    ).toBeTruthy();
    expect(h.startLog).not.toHaveBeenCalled();
  });

  it('ignores events for steps the tour does not have', async () => {
    h.ping = { kind: 'ready', protocol: 2, version: '1', profile: 'staff' };
    render(<WebTourHubPage />);
    await screen.findByRole('button', { name: /Start tour/ });
    await waitFor(() => expect(h.onEvent).not.toBeNull());
    act(() => {
      h.onEvent?.({
        type: 'web-tour/step',
        setId: 's1',
        stepIndex: 0,
        stepId: 'b',
        match: 'none',
      });
      h.onEvent?.({
        type: 'web-tour/step',
        setId: 's1',
        stepIndex: 9,
        stepId: 'a',
        match: 'none',
      });
    });
    expect(h.startLog).not.toHaveBeenCalled();
    expect(h.log.match).not.toHaveBeenCalled();
  });

  it('logs a run the extension reports before the start reply, and records an exit on leaving', async () => {
    h.ping = { kind: 'ready', protocol: 2, version: '1', profile: 'staff' };
    h.start.mockReturnValue(new Promise(() => undefined));
    const { unmount } = render(<WebTourHubPage />);
    const start = await screen.findByRole('button', { name: /Start tour/ });
    await act(async () => {
      fireEvent.click(start);
      await Promise.resolve();
    });
    act(() => {
      h.onEvent?.({
        type: 'web-tour/step',
        setId: 's1',
        stepIndex: 0,
        stepId: 'a',
        match: 'none',
      });
    });
    expect(h.startLog).toHaveBeenCalledWith(
      's1',
      'u1',
      { v: 42, furthest: 0, surface: 'web', from: undefined, admin: false },
      expect.any(Function)
    );
    expect(h.log.match).toHaveBeenCalledWith('a', 'none');
    act(() => {
      h.onEvent?.({ type: 'web-tour/exit', setId: 's1', stepIndex: 0 });
    });
    expect(h.log.end).not.toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: /Resume at step 1/ })
    ).toBeTruthy();
    unmount();
    expect(h.log.end).toHaveBeenCalledWith({ done: false, exit: 0 });
  });

  it('follows a tour it did not start without writing over its run', async () => {
    h.ping = { kind: 'ready', protocol: 2, version: '1', profile: 'staff' };
    render(<WebTourHubPage />);
    await screen.findByRole('button', { name: /Start tour/ });
    await waitFor(() => expect(h.onEvent).not.toBeNull());
    act(() => {
      h.onEvent?.({
        type: 'web-tour/step',
        setId: 's1',
        stepIndex: 1,
        stepId: 'b',
        match: 'role',
      });
    });
    expect(
      screen.getByText(
        'The tour is open in another tab. Your progress shows here.'
      )
    ).toBeTruthy();
    expect(h.startLog).not.toHaveBeenCalled();
  });

  it('continues the run this tab saved after a reload', async () => {
    h.ping = { kind: 'ready', protocol: 2, version: '1', profile: 'staff' };
    const saved = {
      v: 42,
      startedAt: 1,
      furthest: 0,
      done: false,
      misses: ['a'],
      surface: 'web',
      weak: [],
    };
    window.sessionStorage.setItem(
      'spart:web-tour-run:s1:u1',
      JSON.stringify(saved)
    );
    render(<WebTourHubPage />);
    await screen.findByRole('button', { name: /Start tour/ });
    await waitFor(() => expect(h.onEvent).not.toBeNull());
    act(() => {
      h.onEvent?.({
        type: 'web-tour/step',
        setId: 's1',
        stepIndex: 1,
        stepId: 'b',
        match: 'role',
      });
    });
    expect(h.startLog).toHaveBeenCalledWith(
      's1',
      'u1',
      expect.objectContaining({ from: saved }),
      expect.any(Function)
    );
    expect(h.log.match).toHaveBeenCalledWith('b', 'role');
  });

  it('says so when Resume fails, keeping the progress', async () => {
    h.ping = { kind: 'ready', protocol: 2, version: '1', profile: 'staff' };
    h.start.mockResolvedValue({ ok: false, error: 'no-reply' });
    render(<WebTourHubPage />);
    await screen.findByRole('button', { name: /Start tour/ });
    await waitFor(() => expect(h.onEvent).not.toBeNull());
    act(() => {
      h.onEvent?.({
        type: 'web-tour/step',
        setId: 's1',
        stepIndex: 1,
        stepId: 'b',
        match: 'role',
      });
      h.onEvent?.({ type: 'web-tour/closed', setId: 's1', stepIndex: 1 });
    });
    const resume = screen.getByRole('button', { name: /Resume at step 2/ });
    await act(async () => {
      fireEvent.click(resume);
      await Promise.resolve();
    });
    expect(
      screen.getByText("The tour couldn't start. Try again.")
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: /Resume at step 2/ })
    ).toBeTruthy();
  });
});

describe('WebTourHubPage from a public link', () => {
  const staff = {
    kind: 'ready',
    protocol: 2,
    version: '1',
    profile: 'staff',
  } as const;

  it('starts the tour once when the link asks, then drops the ask', async () => {
    window.history.replaceState(null, '', '/tour/s1?start=1');
    h.ping = staff;
    h.start.mockResolvedValue({ ok: true, tabId: 7 });
    render(<WebTourHubPage />);
    await waitFor(() => expect(h.start).toHaveBeenCalledTimes(1));
    expect(h.start).toHaveBeenCalledWith(
      expect.objectContaining({ setId: 's1' }),
      'https://app.schoology.com/home',
      0
    );
    expect(window.location.search).toBe('');
  });

  it('starts over a finished run the extension replays, and a reload never restarts', async () => {
    window.history.replaceState(null, '', '/tour/s1?start=1');
    h.ping = staff;
    let release: (m: Map<string, unknown>) => void = () => undefined;
    const late = new Promise<Map<string, unknown>>((r) => (release = r));
    h.pictures = new Map();
    h.loadPicturesOverride = () => late;
    h.start.mockResolvedValue({ ok: true, tabId: 7 });
    render(<WebTourHubPage />);
    await waitFor(() => expect(h.onEvent).not.toBeNull());
    expect(window.location.search).toBe('');
    act(() => {
      h.onEvent?.({ type: 'web-tour/done', setId: 's1' });
    });
    await act(async () => {
      release(new Map());
      await late;
    });
    await waitFor(() => expect(h.start).toHaveBeenCalledTimes(1));
  });

  it('does not start without the ask', async () => {
    h.ping = staff;
    render(<WebTourHubPage />);
    await screen.findByRole('button', { name: /Start tour/ });
    expect(h.start).not.toHaveBeenCalled();
  });

  it('never asks an extension that opens tours itself to open the link path', async () => {
    window.history.replaceState(null, '', '/tour/from-link?t=abc');
    h.ping = {
      kind: 'ready',
      protocol: 8,
      version: '0.1.13',
      profile: 'staff',
    };
    link.setId.mockResolvedValue(null);
    render(<WebTourHubPage />);
    await waitFor(() => expect(link.setId).toHaveBeenCalledWith('abc'));
    expect(h.open).not.toHaveBeenCalled();
  });

  it('says the tour is unavailable when the link finds no tour', async () => {
    window.history.replaceState(null, '', '/tour/from-link?t=abc');
    link.setId.mockResolvedValue(null);
    render(<WebTourHubPage />);
    expect(
      await screen.findByText(/isn.t available|unavailable/i)
    ).toBeTruthy();
    expect(link.setId).toHaveBeenCalledWith('abc');
  });
});
