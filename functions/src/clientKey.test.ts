import { describe, expect, it } from 'vitest';
import { clientKey, isGoogleProxy } from './clientKey';

const HOSTING_EGRESS = '66.249.93.17';

describe('clientKey behind the Hosting rewrite', () => {
  it('keys on the visitor Hosting appended, not the Hosting egress', () => {
    expect(clientKey(`203.0.113.9, ${HOSTING_EGRESS}`, HOSTING_EGRESS)).toBe(
      '203.0.113.9'
    );
  });

  it('gives two visitors on one Hosting edge their own buckets', () => {
    const first = clientKey(`203.0.113.9,${HOSTING_EGRESS}`, undefined);
    const second = clientKey(`198.51.100.4,${HOSTING_EGRESS}`, undefined);
    expect(first).not.toBe(second);
  });

  it('skips every trailing Google hop', () => {
    expect(
      clientKey('203.0.113.9, 74.125.210.5, 2001:4860:4801:4004::1', undefined)
    ).toBe('203.0.113.9');
  });

  it('accepts an IPv4-mapped Google hop', () => {
    expect(clientKey('203.0.113.9, ::ffff:66.249.93.17', undefined)).toBe(
      '203.0.113.9'
    );
  });

  it('keeps the Hosting hop when nothing sits to its left', () => {
    expect(clientKey(HOSTING_EGRESS, undefined)).toBe(HOSTING_EGRESS);
  });
});

describe('clientKey on a direct call to the function URL', () => {
  it('keys on the caller the platform appended', () => {
    expect(clientKey('203.0.113.9', '10.0.0.1')).toBe('203.0.113.9');
  });

  it('ignores a forged hop the caller put in front', () => {
    expect(clientKey('6.6.6.6, 203.0.113.9', '10.0.0.1')).toBe('203.0.113.9');
  });

  it('ignores a forged Google-looking hop the caller put in front', () => {
    expect(
      clientKey(`6.6.6.6, ${HOSTING_EGRESS}, 203.0.113.9`, undefined)
    ).toBe('203.0.113.9');
  });

  it('gives a caller who rotates forged hops one bucket', () => {
    const keys = new Set(
      ['1.1.1.1', '2.2.2.2', `3.3.3.3, ${HOSTING_EGRESS}`].map((forged) =>
        clientKey(`${forged}, 203.0.113.9`, undefined)
      )
    );
    expect([...keys]).toEqual(['203.0.113.9']);
  });

  it('does not treat a Google Cloud customer address as a proxy', () => {
    expect(clientKey('6.6.6.6, 34.122.10.10', undefined)).toBe('34.122.10.10');
  });
});

describe('clientKey without a forwarded header', () => {
  it('falls back to the socket address, then to unknown', () => {
    expect(clientKey(undefined, '10.0.0.1')).toBe('10.0.0.1');
    expect(clientKey(' , ', undefined)).toBe('unknown');
    expect(clientKey(42, '')).toBe('unknown');
  });
});

describe('isGoogleProxy', () => {
  it('matches only Google-run ranges', () => {
    expect(isGoogleProxy('66.249.93.17')).toBe(true);
    expect(isGoogleProxy('142.250.33.10')).toBe(true);
    expect(isGoogleProxy('2001:4860:4801:4004::1')).toBe(true);
    expect(isGoogleProxy('203.0.113.9')).toBe(false);
    expect(isGoogleProxy('35.191.0.1')).toBe(false);
    expect(isGoogleProxy('not-an-ip')).toBe(false);
  });
});
