import { describe, it, expect, vi } from 'vitest';

const h = vi.hoisted(() => ({
  call: vi.fn(),
  httpsCallable: vi.fn(),
}));
vi.mock('firebase/functions', () => ({ httpsCallable: h.httpsCallable }));
vi.mock('@/config/firebase', () => ({ functions: { app: 'fns' } }));

import {
  SUBMIT_FALLBACK_MESSAGE,
  submitErrorMessage,
  submitLunchReport,
  type LunchReportRequest,
} from './submitLunchReport';

const report: LunchReportRequest = {
  schoolSite: 'orono-intermediate-school',
  timestamp: '12/3/2026, 8:01:00 AM',
  label: '11:30 - GR4 - J. Doe',
  hotLunch: 12,
  bentoBox: 3,
  extraPizza: 2,
  notes: 'Two absent',
  classKey: '11:30 - GR4 #roster-1',
};

const server = { serverSend: true, globalConfig: {} };
const globalConfig = {
  submissionUrl: 'https://script.google.com/macros/s/x/exec',
  schumannSheetId: 'sheet-s',
  intermediateSheetId: 'sheet-i',
};
const direct = { serverSend: false, globalConfig };

describe('submitLunchReport with the preview off', () => {
  const mockFetch = (status: number, text: string) => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: status < 400,
      status,
      text: () => Promise.resolve(text),
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };

  it('posts the old body straight to the Apps Script', async () => {
    h.httpsCallable.mockClear();
    const fetchMock = mockFetch(200, 'Success');
    await submitLunchReport(report, direct);
    const { schoolSite: _site, ...rest } = report;
    expect(fetchMock).toHaveBeenCalledWith(globalConfig.submissionUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...rest, spreadsheetId: 'sheet-i' }),
    });
    expect(h.httpsCallable).not.toHaveBeenCalled();
  });

  it('uses the Schumann sheet for any other site', async () => {
    const fetchMock = mockFetch(200, 'Success');
    await submitLunchReport(
      { ...report, schoolSite: 'schumann-elementary' },
      direct
    );
    expect(fetchMock).toHaveBeenCalledWith(
      globalConfig.submissionUrl,
      expect.objectContaining({
        body: expect.stringContaining('"spreadsheetId":"sheet-s"') as unknown,
      })
    );
  });

  it('sends through the server when the config has no URL', async () => {
    const fetchMock = mockFetch(200, 'Success');
    h.call.mockResolvedValue({ data: { result: 'Success' } });
    h.httpsCallable.mockReturnValue(h.call);
    await submitLunchReport(report, { serverSend: false, globalConfig: {} });
    expect(h.call).toHaveBeenCalledWith(report);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('shows the old messages for a missing sheet or a sheet error', async () => {
    mockFetch(200, 'Success');
    await expect(
      submitLunchReport(report, {
        serverSend: false,
        globalConfig: { submissionUrl: globalConfig.submissionUrl },
      }).catch(submitErrorMessage)
    ).resolves.toBe(
      'No Google Sheet ID configured for this school site. Contact your administrator.'
    );
    mockFetch(200, 'Error: sheet locked');
    await expect(
      submitLunchReport(report, direct).catch(submitErrorMessage)
    ).resolves.toBe('Error: sheet locked');
    mockFetch(500, '');
    await expect(
      submitLunchReport(report, direct).catch(submitErrorMessage)
    ).resolves.toBe('Submission failed with status 500');
    vi.unstubAllGlobals();
  });
});

describe('submitLunchReport', () => {
  it('calls submitLunchCountV1 with the report and nothing else', async () => {
    h.call.mockResolvedValue({ data: { result: 'Success' } });
    h.httpsCallable.mockReturnValue(h.call);
    await submitLunchReport(report, server);
    expect(h.httpsCallable).toHaveBeenCalledWith(
      { app: 'fns' },
      'submitLunchCountV1',
      { timeout: 125_000 }
    );
    expect(h.call).toHaveBeenCalledWith(report);
  });

  it('sends a pizza count the field could not read as null, as the old body did', async () => {
    h.call.mockResolvedValue({ data: { result: 'Success' } });
    h.httpsCallable.mockReturnValue(h.call);
    await submitLunchReport(
      { ...report, extraPizza: Number.parseInt('.5'), hotLunch: Infinity },
      server
    );
    expect(h.call).toHaveBeenCalledWith({
      ...report,
      extraPizza: null,
      hotLunch: null,
    });
    expect(JSON.stringify({ n: NaN })).toBe('{"n":null}');
  });

  it('passes a server refusal up to the widget', async () => {
    const err = Object.assign(new Error('Error: sheet locked'), {
      code: 'functions/aborted',
    });
    h.call.mockRejectedValue(err);
    h.httpsCallable.mockReturnValue(h.call);
    await expect(submitLunchReport(report, server)).rejects.toBe(err);
  });
});

describe('submitErrorMessage', () => {
  it.each([
    'functions/failed-precondition',
    'functions/unavailable',
    'functions/aborted',
    'functions/permission-denied',
  ])('shows the server message for %s', (code) => {
    expect(
      submitErrorMessage(Object.assign(new Error('Say this'), { code }))
    ).toBe('Say this');
  });

  it('drops the status the Functions SDK adds to the message', () => {
    expect(
      submitErrorMessage(
        Object.assign(
          new Error(
            'No submission URL configured. Contact your administrator. [400]'
          ),
          { code: 'functions/failed-precondition' }
        )
      )
    ).toBe('No submission URL configured. Contact your administrator.');
  });

  it.each([
    Object.assign(new Error('internal'), { code: 'functions/internal' }),
    new TypeError('Failed to fetch'),
    'nope',
    null,
  ])('falls back to the connection message for %s', (err) => {
    expect(submitErrorMessage(err)).toBe(SUBMIT_FALLBACK_MESSAGE);
  });
});
