import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: vi.fn((_opts: unknown, handler: unknown) => handler),
}));
vi.mock('firebase-functions/logger', () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));
vi.mock('./functionsInit', () => ({}));
vi.mock('./firebaseAdmin', () => ({ firestore: vi.fn(), auth: vi.fn() }));
vi.mock('./webTourExtension', () => ({ canUseWebTours: vi.fn() }));
vi.mock('./webTours', () => ({ WEB_TOURS_COLLECTION: 'building_web_tours' }));
vi.mock('./webTourHealthSummary', () => ({
  TOUR_HEALTH_PATH: (id: string) =>
    `building_guided_learning_tours/${id}/stats/health`,
}));

import * as logger from 'firebase-functions/logger';
import {
  buildTourHealthEmail,
  runWebTourHealthDigest,
  type DigestDeps,
} from './webTourHealthDigest';

type Data = Record<string, unknown>;

const TOURS = 'building_guided_learning_tours';
const HEALTH = `${TOURS}/set-1/stats/health`;
const SWITCH = 'admin_settings/web_tour_health_emails';
const NOW = new Date('2026-12-31T12:43:00Z');

const docs = new Map<string, Data>();

const exists = () => Object.assign(new Error('exists'), { code: 6 });

const ref = (path: string) => ({
  path,
  get: () => Promise.resolve({ data: () => docs.get(path) }),
});

const db = {
  doc: ref,
  collection: (name: string) => ({
    doc: (id: string) => ref(`${name}/${id}`),
    where: () => ({
      select: () => ({
        get: () =>
          Promise.resolve({
            docs: [...docs]
              .filter(
                ([path]) =>
                  path.startsWith(`${name}/`) && path.split('/').length === 2
              )
              .map(([path, data]) => ({
                id: path.split('/')[1],
                ref: ref(path),
                data: () => data,
              })),
          }),
      }),
    }),
  }),
  runTransaction: async (fn: (tx: unknown) => Promise<unknown>) => {
    const writes: (() => void)[] = [];
    let conflict = false;
    const result = await fn({
      get: (target: { path: string }) => ref(target.path).get(),
      create: (target: { path: string }, data: Data) => {
        if (docs.has(target.path)) conflict = true;
        writes.push(() => docs.set(target.path, data));
      },
      update: (target: { path: string }, data: Data) => {
        writes.push(() =>
          docs.set(target.path, { ...docs.get(target.path), ...data })
        );
      },
    });
    if (conflict) throw exists();
    writes.forEach((write) => write());
    return result;
  },
};

const users: Record<string, string> = {
  maker: 'maker@orono.k12.mn.us',
  publisher: 'publisher@orono.k12.mn.us',
};

const getUser = vi.fn((uid: string) =>
  users[uid]
    ? Promise.resolve({
        email: users[uid],
        emailVerified: true,
        disabled: false,
        providerData: [{ providerId: 'google.com' }],
      })
    : Promise.reject(
        Object.assign(new Error('no user'), { code: 'auth/user-not-found' })
      )
);
const allowed = vi.fn<DigestDeps['allowed']>();

const deps = {
  auth: { getUser },
  allowed,
  origin: 'https://spartboard-dev.web.app',
} as unknown as DigestDeps;

const run = (now = NOW) =>
  runWebTourHealthDigest(
    db as unknown as Parameters<typeof runWebTourHealthDigest>[0],
    deps,
    now
  );

const mail = () =>
  [...docs].filter(([path]) => path.startsWith('mail/')) as [
    string,
    { to: string[]; message: { subject: string; text: string } },
  ][];

const health = () => docs.get(HEALTH) as { alerted: string[] };

beforeEach(() => {
  docs.clear();
  vi.mocked(logger.warn).mockClear();
  allowed.mockReset();
  allowed.mockImplementation(() => Promise.resolve(true));
  docs.set(SWITCH, { enabled: true });
  docs.set(`${TOURS}/set-1`, {
    publishedAt: 100,
    publishedBy: 'publisher',
    set: {
      title: 'Assign a quiz',
      surface: 'web',
      steps: [
        { id: 'a', label: 'Open the library' },
        { id: 'm', message: true },
        { id: 'b', label: 'Select a class' },
        { id: 'c' },
      ],
    },
  });
  docs.set('building_web_tours/set-1', { authorUid: 'maker' });
  docs.set(HEALTH, {
    v: 100,
    runs: 5,
    done: 1,
    steps: {
      c: { misses: 3, weak: 0 },
      b: { misses: 0, weak: 2 },
      a: { misses: 1, weak: 0 },
    },
    alerted: [],
  });
});

describe('web tour health digest', () => {
  it('sends nothing while the switch is off', async () => {
    docs.set(SWITCH, { enabled: false });
    expect(await run()).toEqual({ scanned: 0, queued: 0 });
    docs.delete(SWITCH);
    expect(await run()).toEqual({ scanned: 0, queued: 0 });
    expect(mail()).toEqual([]);
    expect(health().alerted).toEqual([]);
  });

  it('emails the maker and the last publisher, then marks the steps', async () => {
    expect(await run()).toEqual({ scanned: 1, queued: 2 });
    expect(mail().map(([path, doc]) => [path, doc.to])).toEqual([
      [
        'mail/web-tour-health_set-1_100_2026-12-31_maker',
        ['maker@orono.k12.mn.us'],
      ],
      [
        'mail/web-tour-health_set-1_100_2026-12-31_publisher',
        ['publisher@orono.k12.mn.us'],
      ],
    ]);
    expect(mail()[0][1].message.subject).toBe(
      'A web tour needs a fix: Assign a quiz'
    );
    expect(mail()[0][1].message.text).toBe(
      [
        'Some steps in Assign a quiz stopped working for staff who played it.',
        'Step 3, Select a class: found only by a weaker match in 2 of 5 runs.\nStep 4: not found in 3 of 5 runs.',
        'Open the tour to see the suggested fixes: https://spartboard-dev.web.app/web-tours?edit-web-tour=set-1&step=b',
        'You get this email because you made or last published this tour.',
      ].join('\n\n')
    );
    expect(health().alerted).toEqual(['b', 'c']);
  });

  it('reports each step once per published version', async () => {
    await run();
    expect(await run(new Date('2027-01-01T12:43:00Z'))).toMatchObject({
      queued: 0,
    });
    docs.set(HEALTH, {
      ...docs.get(HEALTH),
      steps: { a: { misses: 2, weak: 0 }, c: { misses: 4, weak: 0 } },
    });
    expect(await run(new Date('2027-01-02T12:43:00Z'))).toMatchObject({
      queued: 2,
    });
    expect(mail()).toHaveLength(4);
    expect(mail()[2][1].message.text).toContain(
      'Step 1, Open the library: not found in 2 of 5 runs.'
    );
    expect(mail()[2][1].message.text).not.toContain('Step 4');
    expect(health().alerted).toEqual(['b', 'c', 'a']);
  });

  it('keeps a later step for the next day when today already had mail', async () => {
    await run();
    docs.set(HEALTH, {
      ...docs.get(HEALTH),
      steps: { a: { misses: 2, weak: 0 } },
    });
    expect(await run()).toMatchObject({ queued: 0 });
    expect(health().alerted).toEqual(['b', 'c']);
  });

  it('waits for a summary of the published version', async () => {
    docs.set(HEALTH, { ...docs.get(HEALTH), v: 99 });
    expect(await run()).toEqual({ scanned: 1, queued: 0 });
  });

  it('sends one email when the maker published it', async () => {
    docs.set('building_web_tours/set-1', { authorUid: 'publisher' });
    expect(await run()).toMatchObject({ queued: 1 });
  });

  it('skips a person who fails the web tours gate', async () => {
    allowed.mockImplementation((_email, uid) =>
      Promise.resolve(uid === 'publisher')
    );
    expect(await run()).toMatchObject({ queued: 1 });
    expect(mail()[0][1].to).toEqual(['publisher@orono.k12.mn.us']);
  });

  it.each([
    [
      'the web tours gate',
      () =>
        allowed.mockImplementationOnce(() =>
          Promise.reject(new Error('unavailable for maker@orono.k12.mn.us'))
        ),
    ],
    [
      'the account lookup',
      () =>
        getUser.mockImplementationOnce(() =>
          Promise.reject(new Error('unavailable for maker@orono.k12.mn.us'))
        ),
    ],
  ])(
    'skips the tour for the day when %s throws for one person',
    async (_name, breakOnce) => {
      breakOnce();
      expect(await run()).toEqual({ scanned: 1, queued: 0 });
      expect(mail()).toEqual([]);
      expect(health().alerted).toEqual([]);
      const logged = JSON.stringify(vi.mocked(logger.warn).mock.calls);
      expect(logged).toContain('set-1');
      expect(logged).not.toContain('@');
      expect(await run(new Date('2027-01-01T12:43:00Z'))).toMatchObject({
        queued: 2,
      });
      expect(health().alerted).toEqual(['b', 'c']);
    }
  );

  it('still emails the publisher when the maker has no account', async () => {
    docs.set('building_web_tours/set-1', { authorUid: 'gone' });
    expect(await run()).toMatchObject({ queued: 1 });
    expect(mail()[0][1].to).toEqual(['publisher@orono.k12.mn.us']);
  });

  it('leaves the steps unreported when nobody can get the email', async () => {
    allowed.mockImplementation(() => Promise.resolve(false));
    expect(await run()).toMatchObject({ queued: 0 });
    expect(health().alerted).toEqual([]);
  });
});

describe('buildTourHealthEmail', () => {
  it('escapes the title, the step names and the link', () => {
    const message = buildTourHealthEmail(
      '<b>\nTour',
      [
        {
          stepId: 's',
          number: 2,
          label: '<img>',
          state: 'missed',
          hit: 1,
          runs: 1,
        },
      ],
      'https://x.test/web-tours?edit-web-tour=a&step=s'
    );
    expect(message.subject).toBe('A web tour needs a fix: <b> Tour');
    expect(message.html).not.toContain('<b>');
    expect(message.html).not.toContain('<img>');
    expect(message.html).toContain(
      'Step 2, &lt;img&gt;: not found in 1 of 1 run.'
    );
    expect(message.html).toContain('edit-web-tour=a&amp;step=s');
  });
});
