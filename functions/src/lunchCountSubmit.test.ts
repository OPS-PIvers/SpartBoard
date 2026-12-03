import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
  config: undefined as Record<string, unknown> | undefined,
  docPaths: [] as string[],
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
  isDistrictStaffToken: vi.fn(() => Promise.resolve(false)),
}));
vi.mock('./firebaseAdmin', () => ({
  firestore: () => ({
    doc: (path: string) => {
      h.docPaths.push(path);
      return {
        get: () =>
          Promise.resolve({
            get: (f: string) => (f === 'config' ? h.config : undefined),
          }),
      };
    },
  }),
}));

import {
  NO_SHEET_MESSAGE,
  NO_URL_MESSAGE,
  parseLunchReport,
  submitLunchCountV1,
  submitLunchReport,
  type LunchReportInput,
  type SubmitDeps,
} from './lunchCountSubmit';
import { assertViewAsAllowed } from './viewAsGuard';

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

  beforeEach(() => {
    h.config = CONFIG;
    h.docPaths = [];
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
    expect(h.docPaths).toEqual(['feature_permissions/lunchCount']);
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

  it('lets a verified Google teacher with no staff record send', async () => {
    await expect(
      handler({
        auth: {
          uid: 'u2',
          token: { email: 'new@orono.k12.mn.us', email_verified: true },
        },
        data: report,
      })
    ).resolves.toEqual({ result: 'Success' });
  });

  it('lets a substitute signed in through the portal send', async () => {
    const sub = {
      email: 'sub@orono.k12.mn.us',
      email_verified: true,
      firebase: { sign_in_provider: 'google.com' },
    };
    await expect(
      handler({ auth: { uid: 'sub1', token: sub }, data: report })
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
    h.config = undefined;
    await expect(
      handler({ auth: { uid: 'u1', token }, data: report })
    ).rejects.toMatchObject({
      code: 'failed-precondition',
      message: NO_URL_MESSAGE,
    });
  });
});
