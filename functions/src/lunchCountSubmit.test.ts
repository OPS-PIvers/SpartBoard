import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted((): { db: unknown; staff: boolean } => ({
  db: null,
  staff: true,
}));

vi.mock('firebase-functions/v2/https', () => {
  class HttpsError extends Error {
    constructor(
      public code: string,
      message: string
    ) {
      super(message);
    }
  }
  return {
    HttpsError,
    onCall: (_o: unknown, fn: unknown) => fn,
  };
});
vi.mock('./functionsInit', () => ({}));
vi.mock('./classlinkShared', () => ({ ALLOWED_ORIGINS: [] }));
vi.mock('./viewAsGuard', () => ({
  assertViewAsAllowed: vi.fn(() => Promise.resolve(null)),
}));
vi.mock('./districtStaff', () => ({
  isDistrictStaffToken: vi.fn(() => Promise.resolve(h.staff)),
}));
vi.mock('./firebaseAdmin', () => ({
  firestore: () => h.db,
}));

import {
  LUNCH_SEND_WINDOW_MS,
  LUNCH_SENDS_PER_WINDOW,
  NO_SHEET_MESSAGE,
  NO_URL_MESSAGE,
  parseLunchReport,
  submitLunchCountV1,
  submitLunchReport,
  type LunchReportInput,
  type SubmitDeps,
} from './lunchCountSubmit';
import { assertViewAsAllowed } from './viewAsGuard';
import { makeStubFirestore, type StubData } from './testing/stubFirestore';

const URL = 'https://script.google.com/macros/s/abc/exec';
const CONFIG = {
  submissionUrl: URL,
  schumannSheetId: 'sheet-s',
  intermediateSheetId: 'sheet-i',
};
const report: LunchReportInput = {
  schoolSite: 'schumann-elementary',
  timestamp: '12/3/2026, 8:01:00 AM',
  label: '11:30 - GR1 - J. Doe',
  hotLunch: 10,
  bentoBox: 4,
  extraPizza: 0,
  notes: 'Two absent',
  classKey: '11:30 - GR1 #roster-1',
};

const deps = (
  config: Record<string, unknown>,
  res: { ok: boolean; status: number; text: string } = {
    ok: true,
    status: 200,
    text: 'Success',
  }
) => {
  const post = vi.fn<SubmitDeps['post']>(() => Promise.resolve(res));
  return { readConfig: () => Promise.resolve(config), post };
};

describe('submitLunchReport', () => {
  it('posts the same body the widget used to send, with the Sheet id chosen on the server', async () => {
    const d = deps(CONFIG);
    await expect(submitLunchReport(report, d)).resolves.toEqual({
      result: 'Success',
    });
    expect(d.post).toHaveBeenCalledTimes(1);
    const [url, body] = d.post.mock.calls[0];
    expect(url).toBe(URL);
    expect(JSON.parse(body)).toEqual({
      timestamp: report.timestamp,
      label: report.label,
      hotLunch: 10,
      bentoBox: 4,
      extraPizza: 0,
      notes: 'Two absent',
      spreadsheetId: 'sheet-s',
      classKey: report.classKey,
    });
  });

  it('sends an Intermediate report to the Intermediate sheet', async () => {
    const d = deps(CONFIG);
    await submitLunchReport(
      { ...report, schoolSite: 'orono-intermediate-school', extraPizza: 3 },
      d
    );
    const body = JSON.parse(d.post.mock.calls[0][1]) as Record<string, unknown>;
    expect(body.spreadsheetId).toBe('sheet-i');
    expect(body.extraPizza).toBe(3);
  });

  it('uses the Schumann sheet for any other site, as the widget did', async () => {
    const d = deps(CONFIG);
    await submitLunchReport({ ...report, schoolSite: 'something-else' }, d);
    expect(JSON.parse(d.post.mock.calls[0][1])).toHaveProperty(
      'spreadsheetId',
      'sheet-s'
    );
  });

  it('refuses with the old message when no address is set', async () => {
    const d = deps({ schumannSheetId: 'sheet-s' });
    await expect(submitLunchReport(report, d)).rejects.toMatchObject({
      code: 'failed-precondition',
      message: NO_URL_MESSAGE,
    });
    expect(d.post).not.toHaveBeenCalled();
  });

  it('refuses an address that is not https', async () => {
    const d = deps({ ...CONFIG, submissionUrl: 'http://10.0.0.1/x' });
    await expect(submitLunchReport(report, d)).rejects.toMatchObject({
      code: 'failed-precondition',
    });
    expect(d.post).not.toHaveBeenCalled();
  });

  it('refuses with the old message when the site has no Sheet id', async () => {
    const d = deps({ submissionUrl: URL, schumannSheetId: 'sheet-s' });
    await expect(
      submitLunchReport(
        { ...report, schoolSite: 'orono-intermediate-school' },
        d
      )
    ).rejects.toMatchObject({
      code: 'failed-precondition',
      message: NO_SHEET_MESSAGE,
    });
    expect(d.post).not.toHaveBeenCalled();
  });

  it('reports the status when the endpoint fails', async () => {
    const d = deps(CONFIG, { ok: false, status: 500, text: '' });
    await expect(submitLunchReport(report, d)).rejects.toMatchObject({
      code: 'unavailable',
      message: 'Submission failed with status 500',
    });
  });

  it('passes the endpoint error text through', async () => {
    const d = deps(CONFIG, { ok: true, status: 200, text: 'Error: no sheet' });
    await expect(submitLunchReport(report, d)).rejects.toMatchObject({
      code: 'aborted',
      message: 'Error: no sheet',
    });
  });

  it('turns a network failure into the connection message', async () => {
    const d = deps(CONFIG);
    d.post.mockRejectedValueOnce(new Error('ECONNRESET'));
    await expect(submitLunchReport(report, d)).rejects.toMatchObject({
      code: 'unavailable',
      message: 'Failed to submit report. Check your connection and try again.',
    });
  });
});

describe('parseLunchReport', () => {
  it('accepts what the widget sends', () => {
    expect(parseLunchReport({ ...report, extra: 'ignored' })).toEqual(report);
  });

  it.each([null, undefined])(
    'reports a %s school site to Schumann, as the widget did',
    (site) => {
      expect(parseLunchReport({ ...report, schoolSite: site }).schoolSite).toBe(
        'schumann-elementary'
      );
    }
  );

  it('keeps a blank pizza count as null, as the old JSON body did', () => {
    expect(parseLunchReport({ ...report, extraPizza: null }).extraPizza).toBe(
      null
    );
  });

  it('never takes a spreadsheet id from the caller', () => {
    expect(
      parseLunchReport({ ...report, spreadsheetId: 'attacker' })
    ).not.toHaveProperty('spreadsheetId');
  });

  it.each([
    ['label', 5],
    ['notes', 'x'.repeat(10_001)],
    ['hotLunch', '3'],
    ['schoolSite', 7],
  ])('rejects a bad %s', (field, value) => {
    expect(() => parseLunchReport({ ...report, [field]: value })).toThrow();
  });
});

describe('submitLunchCountV1', () => {
  const handler = submitLunchCountV1 as unknown as (req: unknown) => Promise<{
    result: string;
  }>;
  const fetchMock = vi.fn();
  const token = { email: 't@orono.k12.mn.us', email_verified: true };

  const NOW = Date.now();
  let stub: ReturnType<typeof makeStubFirestore>;
  const seedDb = (extra: Record<string, StubData> = {}) => {
    stub = makeStubFirestore({
      'feature_permissions/lunchCount': { config: CONFIG },
      ...extra,
    });
    h.db = stub.db;
  };
  const subShare = (over: StubData = {}): StubData => ({
    intendedMode: 'substitute',
    subEmails: ['sub@orono.k12.mn.us'],
    expiresAt: NOW + 60 * 60 * 1000,
    hostUid: 'host1',
    ...over,
  });
  const subToken = {
    email: 'sub@orono.k12.mn.us',
    email_verified: true,
    firebase: { sign_in_provider: 'google.com' },
  };

  beforeEach(() => {
    h.staff = true;
    seedDb();
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: () => Promise.resolve('Success'),
    });
    vi.stubGlobal('fetch', fetchMock);
  });

  it('sends a staff report to the configured endpoint from the private config', async () => {
    await expect(
      handler({ auth: { uid: 'u1', token }, data: report })
    ).resolves.toEqual({ result: 'Success' });
    expect(assertViewAsAllowed).toHaveBeenCalledWith(expect.anything(), {
      outward: true,
    });
    const [url, init] = fetchMock.mock.calls[0] as [
      string,
      {
        method: string;
        headers: Record<string, string>;
        body: string;
        redirect: string;
        signal: unknown;
      },
    ];
    expect(url).toBe(URL);
    expect(init.redirect).toBe('follow');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.method).toBe('POST');
    expect(init.headers['Content-Type']).toBe('text/plain;charset=utf-8');
    expect(JSON.parse(init.body)).toHaveProperty('spreadsheetId', 'sheet-s');
  });

  it('refuses a signed-out caller', async () => {
    await expect(handler({ data: report })).rejects.toMatchObject({
      code: 'unauthenticated',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('refuses a district Google account that is not known staff, such as a student', async () => {
    h.staff = false;
    await expect(
      handler({
        auth: {
          uid: 'kid',
          token: { email: 'kid@orono.k12.mn.us', email_verified: true },
        },
        data: report,
      })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('lets a live admin with no staff record send', async () => {
    h.staff = false;
    seedDb({ 'admins/boss@orono.k12.mn.us': { roleId: 'super_admin' } });
    await expect(
      handler({
        auth: {
          uid: 'b1',
          token: { email: 'Boss@orono.k12.mn.us', email_verified: true },
        },
        data: report,
      })
    ).resolves.toEqual({ result: 'Success' });
  });

  it('lets a substitute named on a live substitute share send', async () => {
    h.staff = false;
    seedDb({ 'shared_collections/s1': subShare() });
    await expect(
      handler({ auth: { uid: 'sub1', token: subToken }, data: report })
    ).resolves.toEqual({ result: 'Success' });
  });

  it.each([
    ['expired', { expiresAt: NOW - 1 }],
    ['not open yet', { availableFrom: NOW + 60 * 60 * 1000 }],
    ['not a substitute share', { intendedMode: 'plc' }],
    ['naming someone else', { subEmails: ['other@orono.k12.mn.us'] }],
  ])('refuses a non-staff caller whose share is %s', async (_l, over) => {
    h.staff = false;
    seedDb({ 'shared_collections/s1': subShare(over) });
    await expect(
      handler({ auth: { uid: 'sub1', token: subToken }, data: report })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('limits how often one account can send', async () => {
    for (let i = 0; i < LUNCH_SENDS_PER_WINDOW; i++)
      await handler({ auth: { uid: 'u1', token }, data: report });
    await expect(
      handler({ auth: { uid: 'u1', token }, data: report })
    ).rejects.toMatchObject({ code: 'resource-exhausted' });
    expect(fetchMock).toHaveBeenCalledTimes(LUNCH_SENDS_PER_WINDOW);
    await expect(
      handler({ auth: { uid: 'u2', token }, data: report })
    ).resolves.toEqual({ result: 'Success' });
  });

  it('lets an account send again once the window has passed', async () => {
    seedDb({
      'lunch_count_sends/u1': {
        at: Array.from(
          { length: LUNCH_SENDS_PER_WINDOW },
          () => NOW - LUNCH_SEND_WINDOW_MS - 1
        ),
      },
    });
    await expect(
      handler({ auth: { uid: 'u1', token }, data: report })
    ).resolves.toEqual({ result: 'Success' });
  });

  it.each([
    ['anonymous', { firebase: { sign_in_provider: 'anonymous' } }],
    [
      'anonymous with an email',
      { ...token, firebase: { sign_in_provider: 'anonymous' } },
    ],
    ['student', { ...token, studentRole: true }],
    ['PIN', { ...token, pinLogin: true }],
    ['deactivated', { ...token, deactivated: true }],
    ['unverified', { email: 't@orono.k12.mn.us', email_verified: false }],
    [
      'verified gmail.com',
      { email: 'someone@gmail.com', email_verified: true },
    ],
    [
      'look-alike domain',
      { email: 'x@orono.k12.mn.us.evil.com', email_verified: true },
    ],
  ])('refuses a %s session', async (_label, tok) => {
    await expect(
      handler({ auth: { uid: 'x', token: tok }, data: report })
    ).rejects.toMatchObject({ code: 'permission-denied' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('ignores a spreadsheet id in the request', async () => {
    await handler({
      auth: { uid: 'u1', token },
      data: { ...report, spreadsheetId: 'attacker-sheet' },
    });
    const init = fetchMock.mock.calls[0][1] as { body: string };
    expect(JSON.parse(init.body)).toHaveProperty('spreadsheetId', 'sheet-s');
  });

  it('refuses when the admin config is missing', async () => {
    seedDb({ 'feature_permissions/lunchCount': {} });
    await expect(
      handler({ auth: { uid: 'u1', token }, data: report })
    ).rejects.toMatchObject({
      code: 'failed-precondition',
      message: NO_URL_MESSAGE,
    });
  });
});
