import { describe, expect, it } from 'vitest';
import { clientKey, hostingClientKey, isHostingEgress } from './clientKey';

const HOSTING_EGRESS = '66.249.93.17';

describe('clientKey for callables reached directly', () => {
  it('uses the hop the platform appends, not what the caller sent first', () => {
    expect(clientKey('6.6.6.6, 1.2.3.4', '10.0.0.1')).toBe('1.2.3.4');
    expect(clientKey('1.2.3.4', '10.0.0.1')).toBe('1.2.3.4');
  });

  it('keeps the last hop for a caller inside a Google range', () => {
    expect(clientKey(`6.6.6.6, ${HOSTING_EGRESS}`, undefined)).toBe(
      HOSTING_EGRESS
    );
  });

  it('falls back to the socket address, then to unknown', () => {
    expect(clientKey(undefined, '10.0.0.1')).toBe('10.0.0.1');
    expect(clientKey(' , ', undefined)).toBe('unknown');
    expect(clientKey(42, '')).toBe('unknown');
  });
});

describe('hostingClientKey behind the Hosting rewrite', () => {
  it('keys on the visitor Hosting appended, not the Hosting egress', () => {
    expect(
      hostingClientKey(`203.0.113.9, ${HOSTING_EGRESS}`, HOSTING_EGRESS)
    ).toBe('203.0.113.9');
  });

  it('gives two visitors on one Hosting edge their own buckets', () => {
    const first = hostingClientKey(`203.0.113.9,${HOSTING_EGRESS}`, undefined);
    const second = hostingClientKey(
      `198.51.100.4,${HOSTING_EGRESS}`,
      undefined
    );
    expect(first).not.toBe(second);
  });

  it('skips exactly one trailing Google hop', () => {
    expect(
      hostingClientKey(
        '203.0.113.9, 66.249.80.4, 2001:4860:4801:4004::1',
        undefined
      )
    ).toBe('66.249.80.4');
  });

  it('skips a Google hop that carries a port', () => {
    expect(hostingClientKey('203.0.113.9, 66.249.93.17:443', undefined)).toBe(
      '203.0.113.9'
    );
    expect(
      hostingClientKey('203.0.113.9, [2001:4860:4801:4004::1]:443', undefined)
    ).toBe('203.0.113.9');
  });

  it('skips a Google hop in dotted or hex IPv4-mapped form', () => {
    expect(
      hostingClientKey('203.0.113.9, ::ffff:66.249.93.17', undefined)
    ).toBe('203.0.113.9');
    expect(hostingClientKey('203.0.113.9, ::ffff:42f9:5d11', undefined)).toBe(
      '203.0.113.9'
    );
  });

  it('returns a non-IP entry left of a Google hop as the key', () => {
    expect(hostingClientKey(`garbage, ${HOSTING_EGRESS}`, undefined)).toBe(
      'garbage'
    );
  });

  it('keeps the Google hop when nothing sits to its left', () => {
    expect(hostingClientKey(HOSTING_EGRESS, undefined)).toBe(HOSTING_EGRESS);
  });

  it('keeps the last hop when Hosting egress is outside the narrow ranges', () => {
    expect(hostingClientKey('203.0.113.9, 74.125.210.5', undefined)).toBe(
      '74.125.210.5'
    );
  });
});

describe('hostingClientKey on a direct call to the function URL', () => {
  it('ignores a forged hop the caller put in front', () => {
    expect(hostingClientKey('6.6.6.6, 203.0.113.9', '10.0.0.1')).toBe(
      '203.0.113.9'
    );
  });

  it('ignores a forged Google-looking hop the caller put in front', () => {
    expect(
      hostingClientKey(`6.6.6.6, ${HOSTING_EGRESS}, 203.0.113.9`, undefined)
    ).toBe('203.0.113.9');
  });

  it('gives a caller who rotates forged hops one bucket', () => {
    const keys = new Set(
      ['1.1.1.1', '2.2.2.2', `3.3.3.3, ${HOSTING_EGRESS}`].map((forged) =>
        hostingClientKey(`${forged}, 203.0.113.9`, undefined)
      )
    );
    expect([...keys]).toEqual(['203.0.113.9']);
  });

  it('does not treat a Google Cloud customer address as Hosting', () => {
    expect(hostingClientKey('6.6.6.6, 34.122.10.10', undefined)).toBe(
      '34.122.10.10'
    );
  });

  it('falls back like clientKey without a forwarded header', () => {
    expect(hostingClientKey(undefined, '10.0.0.1')).toBe('10.0.0.1');
    expect(hostingClientKey(' , ', undefined)).toBe('unknown');
  });
});

describe('isHostingEgress', () => {
  it('matches only the narrow Hosting egress ranges', () => {
    expect(isHostingEgress('66.249.93.17')).toBe(true);
    expect(isHostingEgress('2001:4860:4801:4004::1')).toBe(true);
    expect(isHostingEgress('142.250.33.10')).toBe(false);
    expect(isHostingEgress('203.0.113.9')).toBe(false);
    expect(isHostingEgress('not-an-ip')).toBe(false);
  });
});
