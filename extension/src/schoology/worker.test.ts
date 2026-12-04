import { describe, expect, it, vi } from 'vitest';
import { createSchoologyWorker, type SchoologyWorkerDeps } from './worker';
import { MAX_FETCH_BYTES, toBase64 } from './payload';
import { sendOutcome } from './sendOutcome';
import { SchoologyReadError } from './readResult';

const QUIZ_URL =
  'https://orono.schoology.com/assignment/5/assessment_questions';

function setup(over: Partial<SchoologyWorkerDeps> = {}) {
  let stored: { enabled: boolean; at: number } | undefined;
  const deps: SchoologyWorkerDeps = {
    origins: ['https://spartboard.web.app'],
    isStaff: () => Promise.resolve(true),
    status: vi.fn(() =>
      Promise.resolve({
        ok: true as const,
        value: { enabled: true, hasAccount: true },
      })
    ),
    send: vi.fn(() =>
      Promise.resolve({
        ok: true as const,
        value: { questions: 3, pictures: 1 },
      })
    ),
    loadStatus: () => Promise.resolve(stored),
    saveStatus: (s) => {
      stored = s;
      return Promise.resolve();
    },
    inject: vi.fn(() => Promise.resolve()),
    boardTabs: () => Promise.resolve([]),
    focus: vi.fn(() => Promise.resolve()),
    askForReview: vi.fn(() => Promise.resolve(true)),
    navigate: vi.fn(() => Promise.resolve()),
    openTab: vi.fn(() => Promise.resolve()),
    now: () => 1_000_000,
    ...over,
  };
  return { deps, worker: createSchoologyWorker(deps) };
}

describe('Schoology worker', () => {
  it('injects the button on quiz pages only, asking the server once', async () => {
    const { deps, worker } = setup();
    await worker.navigated(1, 0, QUIZ_URL);
    await worker.navigated(1, 0, QUIZ_URL);
    await worker.navigated(1, 0, 'https://orono.schoology.com/home');
    await worker.navigated(1, 3, QUIZ_URL);
    expect(deps.inject).toHaveBeenCalledTimes(2);
    expect(deps.status).toHaveBeenCalledOnce();
  });

  it('shows nothing without the flag or outside a staff profile', async () => {
    const off = setup({
      status: () =>
        Promise.resolve({
          ok: true as const,
          value: { enabled: false, hasAccount: true },
        }),
    });
    await off.worker.navigated(1, 0, QUIZ_URL);
    expect(off.deps.inject).not.toHaveBeenCalled();
    const student = setup({ isStaff: () => Promise.resolve(false) });
    await student.worker.navigated(1, 0, QUIZ_URL);
    expect(student.deps.status).not.toHaveBeenCalled();
    expect(student.deps.inject).not.toHaveBeenCalled();
  });

  it('injects again when Materials moves into a subfolder', async () => {
    const { deps, worker } = setup();
    const root = 'https://orono.schoology.com/course/7595131723/materials';
    await worker.navigated(1, 0, root);
    await worker.navigated(1, 0, `${root}?f=998122482`);
    expect(deps.inject).toHaveBeenCalledTimes(2);
  });

  it('refuses readers on pages the Send block list covers', async () => {
    const { deps, worker } = setup({
      blocked: (url) => Promise.resolve(url.includes('/assignment/5')),
    });
    await worker.navigated(1, 0, QUIZ_URL);
    expect(deps.inject).not.toHaveBeenCalled();
    expect(
      await worker.message({ type: 'schoology/send', request: {} }, QUIZ_URL)
    ).toEqual({
      ok: false,
      why: 'no-access',
      message: 'Your district turned off sending from this page.',
    });
    expect(deps.send).not.toHaveBeenCalled();
  });

  it('sends only for Schoology pages', async () => {
    const { deps, worker } = setup();
    const msg = { type: 'schoology/send', request: { quiz: {} } };
    await expect(worker.message(msg, QUIZ_URL)).resolves.toEqual({
      ok: true,
      questions: 3,
      pictures: 1,
    });
    await expect(
      worker.message(msg, 'https://evil.test/assignment/5')
    ).resolves.toEqual({ ok: false, why: 'no-access' });
    expect(deps.send).toHaveBeenCalledOnce();
    expect(worker.message({ type: 'tours/list' }, QUIZ_URL)).toBeNull();
  });

  it('focuses an open board and asks it for the review instead of reloading', async () => {
    const tab = {
      id: 7,
      windowId: 2,
      origin: 'https://spartboard.web.app',
      ready: true,
    };
    const { deps, worker } = setup({ boardTabs: () => Promise.resolve([tab]) });
    await worker.message({ type: 'schoology/open' }, QUIZ_URL);
    expect(deps.focus).toHaveBeenCalledWith(tab);
    expect(deps.askForReview).toHaveBeenCalledWith(7);
    expect(deps.navigate).not.toHaveBeenCalled();
    expect(deps.openTab).not.toHaveBeenCalled();
  });

  it('loads the review URL in a board that is discarded or loading, and opens a new tab for one not listening', async () => {
    const asleep = {
      id: 7,
      windowId: 2,
      origin: 'http://localhost:3000',
      ready: false,
    };
    const first = setup({ boardTabs: () => Promise.resolve([asleep]) });
    await first.worker.openReview();
    expect(first.deps.askForReview).not.toHaveBeenCalled();
    expect(first.deps.navigate).toHaveBeenCalledWith(
      7,
      'http://localhost:3000/?schoologyImport=1'
    );

    const deaf = { ...asleep, ready: true };
    const second = setup({
      boardTabs: () => Promise.resolve([deaf]),
      askForReview: vi.fn(() => Promise.resolve(false)),
    });
    await second.worker.openReview();
    expect(second.deps.navigate).not.toHaveBeenCalled();
    expect(second.deps.openTab).toHaveBeenCalledWith(
      'http://localhost:3000/?schoologyImport=1'
    );

    const failing = setup({
      boardTabs: () => Promise.resolve([deaf]),
      askForReview: vi.fn(() => Promise.reject(new Error('no tab'))),
    });
    await failing.worker.openReview();
    expect(failing.deps.navigate).not.toHaveBeenCalled();
    expect(failing.deps.openTab).toHaveBeenCalledOnce();
  });

  it('opens a new tab instead of reloading a PLC or gradebook page that is loading', async () => {
    const plc = {
      id: 7,
      windowId: 2,
      origin: 'http://localhost:3000',
      path: '/plc/abc',
      ready: false,
    };
    const { deps, worker } = setup({ boardTabs: () => Promise.resolve([plc]) });
    await worker.openReview();
    expect(deps.navigate).not.toHaveBeenCalled();
    expect(deps.openTab).toHaveBeenCalledWith(
      'http://localhost:3000/?schoologyImport=1'
    );
  });

  it('focuses a tab already showing the review instead of opening another', async () => {
    const shown = {
      id: 7,
      windowId: 2,
      origin: 'http://localhost:3000',
      ready: true,
      reviewing: true,
    };
    const { deps, worker } = setup({
      boardTabs: () => Promise.resolve([shown]),
      askForReview: vi.fn(() => Promise.resolve(false)),
    });
    await worker.openReview();
    expect(deps.focus).toHaveBeenCalledWith(shown);
    expect(deps.openTab).not.toHaveBeenCalled();
    expect(deps.navigate).not.toHaveBeenCalled();
  });

  it('opens a new tab on the review when no board is open', async () => {
    const { deps, worker } = setup();
    await worker.openReview();
    expect(deps.openTab).toHaveBeenCalledWith(
      'https://spartboard.web.app/?schoologyImport=1'
    );
  });
});

describe('sendOutcome', () => {
  it("prefers the server's wording, then a plain reason", () => {
    expect(sendOutcome({ ok: true, questions: 1, pictures: 0 })).toEqual({
      ok: true,
      text: 'Sent 1 question.',
    });
    expect(
      sendOutcome({ ok: false, why: 'no-access', message: 'Review first.' })
    ).toEqual({ ok: false, text: 'Review first.' });
    expect(sendOutcome({ ok: false, why: 'offline' }).text).toMatch(
      /reach SpartBoard/
    );
    expect(
      sendOutcome(new SchoologyReadError('no questions were found.')).text
    ).toBe("Couldn't read this quiz: no questions were found.");
  });
});

describe('Schoology worker pictures', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2]);
  const LEARNOSITY =
    'https://assets.learnosity.com/organisations/1/media/a.png';

  it("downloads another site's picture without the teacher's cookies", async () => {
    const fetchPicture = vi.fn(() => Promise.resolve(new Response(PNG)));
    const { worker } = setup({ fetchPicture });
    await expect(
      worker.message({ type: 'schoology/picture', url: LEARNOSITY }, QUIZ_URL)
    ).resolves.toEqual({ ok: true, data: toBase64(PNG) });
    const [calledUrl, init] = fetchPicture.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(calledUrl).toBe(LEARNOSITY);
    expect(init.credentials).toBe('omit');
    expect(init.redirect).toBe('manual');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("sends the sign-in only to Schoology's own file host", async () => {
    const fetchPicture = vi.fn(() => Promise.resolve(new Response(PNG)));
    const { worker } = setup({ fetchPicture });
    const url = 'https://files-cdn.schoology.com/abc';
    await worker.message({ type: 'schoology/picture', url }, QUIZ_URL);
    const [calledUrl, init] = fetchPicture.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(calledUrl).toBe(url);
    expect(init.credentials).toBe('include');
    expect(init.redirect).toBe('manual');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('refuses local and intranet addresses, and other pages asking', async () => {
    const fetchPicture = vi.fn(() => Promise.resolve(new Response(PNG)));
    const { worker } = setup({ fetchPicture });
    for (const url of [
      'http://192.168.1.10/a.png',
      'http://localhost/a.png',
      'http://localhost./a.png',
      'http://printer.corp./a.png',
      'http://nas.localdomain/a.png',
      'http://files-cdn.schoology.com/abc',
      'http://printer/a.png',
      'https://router.lan/a.png',
      'https://[::1]/a.png',
      'https://example.com:8443/a.png',
      'file:///C:/a.png',
    ])
      await expect(
        worker.message({ type: 'schoology/picture', url }, QUIZ_URL)
      ).resolves.toEqual({ ok: false });
    await expect(
      worker.message(
        { type: 'schoology/picture', url: LEARNOSITY },
        'https://evil.test/x'
      )
    ).resolves.toEqual({ ok: false, why: 'no-access' });
    expect(fetchPicture).not.toHaveBeenCalled();
  });

  const redirect = (to: string) =>
    new Response(null, { status: 302, headers: { Location: to } });
  const opaque = () => {
    const res = new Response(null);
    Object.defineProperty(res, 'type', { value: 'opaqueredirect' });
    return res;
  };
  const calls = (fn: ReturnType<typeof vi.fn>) =>
    fn.mock.calls as unknown as [string, RequestInit][];

  it('refuses a failure and an oversized file', async () => {
    const huge = new Response(PNG, {
      headers: { 'Content-Length': String(MAX_FETCH_BYTES + 1) },
    });
    for (const res of [new Response('', { status: 403 }), huge]) {
      const { worker } = setup({ fetchPicture: () => Promise.resolve(res) });
      await expect(
        worker.message({ type: 'schoology/picture', url: LEARNOSITY }, QUIZ_URL)
      ).resolves.toEqual({ ok: false });
    }
  });

  it('never requests a redirect to an IP literal, a local name or another port', async () => {
    for (const to of [
      'http://10.0.0.5/a.png',
      'http://localhost/a.png',
      'https://example.com:8443/a.png',
      'file:///C:/a.png',
    ]) {
      const fetchPicture = vi.fn(() => Promise.resolve(redirect(to)));
      const { worker } = setup({ fetchPicture });
      await expect(
        worker.message({ type: 'schoology/picture', url: LEARNOSITY }, QUIZ_URL)
      ).resolves.toEqual({ ok: false });
      expect(fetchPicture).toHaveBeenCalledTimes(1);
    }
  });

  it("follows a checked redirect, sending the sign-in only to Schoology's hosts", async () => {
    const fetchPicture = vi
      .fn()
      .mockResolvedValueOnce(redirect('https://app.schoology.com/f/1'))
      .mockResolvedValueOnce(redirect('https://cdn.example.net/f/1?sig=x'))
      .mockResolvedValueOnce(new Response(PNG));
    const { worker } = setup({ fetchPicture });
    await expect(
      worker.message(
        {
          type: 'schoology/picture',
          url: 'https://files-cdn.schoology.com/abc',
        },
        QUIZ_URL
      )
    ).resolves.toEqual({ ok: true, data: toBase64(PNG) });
    expect(calls(fetchPicture).map(([u, i]) => [u, i.credentials])).toEqual([
      ['https://files-cdn.schoology.com/abc', 'include'],
      ['https://app.schoology.com/f/1', 'include'],
      ['https://cdn.example.net/f/1?sig=x', 'omit'],
    ]);
    expect(calls(fetchPicture).every(([, i]) => i.redirect === 'manual')).toBe(
      true
    );
  });

  it('gives up after three redirects', async () => {
    const fetchPicture = vi.fn(() =>
      Promise.resolve(redirect('https://cdn.example.net/again'))
    );
    const { worker } = setup({ fetchPicture });
    await expect(
      worker.message({ type: 'schoology/picture', url: LEARNOSITY }, QUIZ_URL)
    ).resolves.toEqual({ ok: false });
    expect(fetchPicture).toHaveBeenCalledTimes(4);
  });

  it('follows a hidden redirect only from Schoology or Learnosity, with cookies only for Schoology', async () => {
    const signed = new Response(PNG);
    Object.defineProperty(signed, 'url', {
      value: `https://media.example-cdn.net/a.png?sig=${'x'.repeat(4000)}`,
    });
    const fetchPicture = vi
      .fn()
      .mockResolvedValueOnce(opaque())
      .mockResolvedValueOnce(signed);
    const { worker } = setup({ fetchPicture });
    const url = 'https://files-cdn.schoology.com/abc';
    await expect(
      worker.message({ type: 'schoology/picture', url }, QUIZ_URL)
    ).resolves.toEqual({ ok: true, data: toBase64(PNG) });
    expect(calls(fetchPicture)[1]).toEqual([
      url,
      expect.objectContaining({ credentials: 'include', redirect: 'follow' }),
    ]);

    const learnosity = vi
      .fn()
      .mockResolvedValueOnce(opaque())
      .mockResolvedValueOnce(new Response(PNG));
    const third = setup({ fetchPicture: learnosity });
    await third.worker.message(
      { type: 'schoology/picture', url: LEARNOSITY },
      QUIZ_URL
    );
    expect(calls(learnosity)[1]).toEqual([
      LEARNOSITY,
      expect.objectContaining({ credentials: 'omit', redirect: 'follow' }),
    ]);

    const other = vi.fn(() => Promise.resolve(opaque()));
    const second = setup({ fetchPicture: other });
    await expect(
      second.worker.message(
        { type: 'schoology/picture', url: 'https://pics.example.com/a.png' },
        QUIZ_URL
      )
    ).resolves.toEqual({ ok: false });
    expect(other).toHaveBeenCalledTimes(1);
  });

  it('follows a Google Drive link to its download host, without cookies', async () => {
    const download = new Response(PNG);
    Object.defineProperty(download, 'url', {
      value: 'https://drive.usercontent.google.com/download?id=abc&export=view',
    });
    const fetchPicture = vi
      .fn()
      .mockResolvedValueOnce(opaque())
      .mockResolvedValueOnce(download);
    const { worker } = setup({ fetchPicture });
    const url = 'https://drive.google.com/uc?id=abc&export=view';
    await expect(
      worker.message({ type: 'schoology/picture', url }, QUIZ_URL)
    ).resolves.toEqual({ ok: true, data: toBase64(PNG) });
    expect(
      calls(fetchPicture).map(([u, i]) => [u, i.credentials, i.redirect])
    ).toEqual([
      [url, 'omit', 'manual'],
      [url, 'omit', 'follow'],
    ]);

    const lookalike = vi.fn(() => Promise.resolve(opaque()));
    const second = setup({ fetchPicture: lookalike });
    await expect(
      second.worker.message(
        {
          type: 'schoology/picture',
          url: 'https://googleusercontent.com.evil.example/a',
        },
        QUIZ_URL
      )
    ).resolves.toEqual({ ok: false });
    expect(lookalike).toHaveBeenCalledTimes(1);
  });

  it('refuses a hidden redirect that landed in the local network', async () => {
    const intranet = new Response(PNG);
    Object.defineProperty(intranet, 'url', { value: 'http://10.0.0.5/a.png' });
    const fetchPicture = vi
      .fn()
      .mockResolvedValueOnce(opaque())
      .mockResolvedValueOnce(intranet);
    const { worker } = setup({ fetchPicture });
    await expect(
      worker.message({ type: 'schoology/picture', url: LEARNOSITY }, QUIZ_URL)
    ).resolves.toEqual({ ok: false });
  });
});
